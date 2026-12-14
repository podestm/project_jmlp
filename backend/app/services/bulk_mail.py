"""Hromadný e-mail kontaktům: příjemci, pojistky proti omylu a historie odeslaného."""

import hashlib
import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from .mailer import MailRejected, MailUnconfirmed, mail_mode, send_mail

# Komu e-mail šel: zkouška na jednu adresu, nebo vybraní příjemci.
TEST_AUDIENCE = "test"
CONTACTS_AUDIENCE = "contacts"

# Kolik posledních e-mailů ukazuje historie.
HISTORY_LIMIT = 50

# `pending`: odesílání začalo a výsledek neznáme (běží, spadlo spojení nebo server).
# `failed` je jediný stav, kdy e-mail jistě neodešel. `dry_run`: jen nanečisto.

# Výběr příjemců a zápis do historie nesmí dělat dva workery najednou (dvojklik).
_SEND_LOCK = "jmlp_bulk_mail"
_SEND_LOCK_TIMEOUT_SECONDS = 10


class MailConflict(Exception):
    """E-mail teď poslat nejde: chybí zkouška, nebo už odešel."""


def _contact_emails(db: Session, contact_ids: list[int]) -> list[str]:
    if not contact_ids:
        return []
    rows = db.execute(
        text("SELECT id, email FROM fuj_jmlp_contact WHERE id IN :ids ORDER BY id").bindparams(
            bindparam("ids", expanding=True)
        ),
        {"ids": contact_ids},
    ).all()
    if len(rows) != len(set(contact_ids)):
        raise MailConflict(
            "Některý z vybraných kontaktů mezitím někdo smazal, zkontrolujte výběr a odešlete znovu."
        )
    return [row.email for row in rows]


def _unique_emails(emails: list[str]) -> list[str]:
    """Bez opakování - člen výboru může mít stejnou adresu jako klub."""
    unique: dict[str, str] = {}
    for email in emails:
        unique.setdefault(email.strip().lower(), email.strip())
    return list(unique.values())


def _content_hash(subject: str, body: str) -> str:
    return hashlib.sha256(json.dumps([subject, body]).encode()).hexdigest()


def list_mails(db: Session) -> list[dict[str, Any]]:
    """Poslední e-maily od nejnovějšího, i zkušební."""
    rows = db.execute(
        text("""
        SELECT m.id, m.audience, m.subject, m.body, m.reply_to, m.recipients, m.refused, m.status, m.error,
               m.created_at, COALESCE(NULLIF(a.full_name, ''), a.email) AS sent_by
        FROM fuj_jmlp_mail m
        LEFT JOIN fuj_jmlp_admin a ON a.id = m.sent_by
        ORDER BY m.id DESC
        LIMIT :limit
    """),
        {"limit": HISTORY_LIMIT},
    ).mappings()
    return [
        {
            **row,
            "recipients": json.loads(row["recipients"]),
            "refused": json.loads(row["refused"]),
            "created_at": row["created_at"].replace(tzinfo=UTC),
        }
        for row in rows
    ]


def _was_tested(db: Session, *, subject: str, body: str, reply_to: str) -> bool:
    """Stejný e-mail včetně adresy pro odpovědi: překlep v ní by odpovědi ztratil."""
    # Zkouška nanečisto nikomu nic neukázala, naostro proto nestačí.
    tested_status = "dry_run" if mail_mode() == "dry_run" else "sent"
    return bool(
        db.execute(
            text("""
            SELECT 1 FROM fuj_jmlp_mail
            WHERE audience = :audience AND content_hash = :hash AND reply_to = :reply_to
              AND status = :status
            LIMIT 1
        """),
            {
                "audience": TEST_AUDIENCE,
                "hash": _content_hash(subject, body),
                "reply_to": reply_to,
                "status": tested_status,
            },
        ).first()
    )


def _already_received(db: Session, *, subject: str, body: str) -> set[str]:
    """Adresy (malými písmeny), kterým stejný e-mail odešel nebo mohl odejít."""
    rows = db.execute(
        text("""
        SELECT recipients, refused FROM fuj_jmlp_mail
        WHERE audience <> :test AND content_hash = :hash AND status <> 'failed'
          AND (:dry_run OR status <> 'dry_run')
    """),
        {
            "test": TEST_AUDIENCE,
            "hash": _content_hash(subject, body),
            "dry_run": mail_mode() == "dry_run",
        },
    )
    received: set[str] = set()
    for row in rows:
        received |= set(json.loads(row.recipients)) - set(json.loads(row.refused))
    return {email.lower() for email in received}


def _start_log(
    db: Session,
    *,
    audience: str,
    subject: str,
    body: str,
    reply_to: str,
    recipients: list[str],
    admin_id: int,
) -> int:
    result = db.execute(
        text("""
        INSERT INTO fuj_jmlp_mail
          (audience, subject, body, reply_to, content_hash, recipients, refused, status, sent_by,
           created_at)
        VALUES (:audience, :subject, :body, :reply_to, :hash, :recipients, '[]', 'pending',
                :admin_id, :now)
    """),
        {
            "audience": audience,
            "subject": subject,
            "body": body,
            "reply_to": reply_to,
            "hash": _content_hash(subject, body),
            "recipients": json.dumps(recipients, ensure_ascii=False),
            "admin_id": admin_id,
            "now": datetime.now(UTC).replace(tzinfo=None),
        },
    )
    return result.lastrowid


@contextmanager
def _send_lock(db: Session) -> Iterator[None]:
    """Pojmenovaný zámek MySQL. Drží ho spojení, uvnitř se proto nesmí commitovat."""
    acquired = db.execute(
        text("SELECT GET_LOCK(:name, :timeout)"),
        {"name": _SEND_LOCK, "timeout": _SEND_LOCK_TIMEOUT_SECONDS},
    ).scalar()
    if acquired != 1:
        raise MailConflict("Právě se odesílá jiný e-mail, zkuste to za chvíli.")
    try:
        yield
    finally:
        db.execute(text("SELECT RELEASE_LOCK(:name)"), {"name": _SEND_LOCK})


def _finish_log(
    db: Session, mail_id: int, *, status: str, refused: set[str] = frozenset(), error: str = ""
) -> None:
    db.execute(
        text("""
        UPDATE fuj_jmlp_mail SET status = :status, refused = :refused, error = :error
        WHERE id = :id
    """),
        {
            "status": status,
            "refused": json.dumps(sorted(refused), ensure_ascii=False),
            "error": error or None,
            "id": mail_id,
        },
    )
    db.commit()


def _deliver(
    db: Session,
    mail_id: int,
    *,
    subject: str,
    body: str,
    reply_to: str,
    recipients: list[str],
    to: str | None = None,
) -> None:
    """Odešle e-mail už zapsaný v historii a doplní k němu výsledek."""
    if mail_mode() == "dry_run":
        _finish_log(db, mail_id, status="dry_run")
        return
    try:
        refused = send_mail(
            subject=subject, body=body, recipients=recipients, reply_to=reply_to, to=to
        )
    except MailRejected as exc:
        _finish_log(db, mail_id, status="failed", error=str(exc))
        raise
    except MailUnconfirmed as exc:
        _finish_log(db, mail_id, status="pending", error=str(exc))
        raise
    _finish_log(db, mail_id, status="sent", refused=refused)


def _require_mailbox() -> None:
    if mail_mode() == "off":
        raise MailRejected("Odesílání e-mailů není na serveru nastavené.")


def send_test(
    db: Session, *, subject: str, body: str, reply_to: str, email: str, admin_id: int
) -> None:
    """Zkušební e-mail na jednu adresu."""
    _require_mailbox()
    content = {"subject": subject, "body": body, "reply_to": reply_to, "recipients": [email]}
    mail_id = _start_log(db, audience=TEST_AUDIENCE, admin_id=admin_id, **content)
    db.commit()
    _deliver(db, mail_id, to=email, **content)


def send_to_contacts(
    db: Session,
    *,
    subject: str,
    body: str,
    reply_to: str,
    contact_ids: list[int],
    extra_emails: list[str],
    admin_id: int,
) -> None:
    """Pošle e-mail vybraným kontaktům a dopsaným adresám.

    Stejný text musí mít za sebou zkušební odeslání. Kdo ho už dostal (nebo
    mohl dostat), toho vynechá - dá se tak bezpečně doposlat dalším lidem.
    """
    _require_mailbox()
    selected = _unique_emails([*_contact_emails(db, contact_ids), *extra_emails])
    if not selected:
        raise MailConflict("Vyberte aspoň jednoho příjemce.")
    if not _was_tested(db, subject=subject, body=body, reply_to=reply_to):
        raise MailConflict("Nejdřív si tento text pošlete jako zkušební e-mail.")
    with _send_lock(db):
        received = _already_received(db, subject=subject, body=body)
        recipients = [email for email in selected if email.lower() not in received]
        if not recipients:
            raise MailConflict(
                "Stejný e-mail už všem vybraným odešel nebo mohl odejít, podívejte se do historie."
            )
        content = {
            "subject": subject,
            "body": body,
            "reply_to": reply_to,
            "recipients": recipients,
        }
        mail_id = _start_log(db, audience=CONTACTS_AUDIENCE, admin_id=admin_id, **content)
    db.commit()
    _deliver(db, mail_id, **content)
