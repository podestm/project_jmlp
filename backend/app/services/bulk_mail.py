"""Hromadný e-mail kontaktům: příjemci, pojistky proti omylu a historie odeslaného."""

import hashlib
import json
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from .mailer import MailRejected, MailUnconfirmed, mail_mode, send_mail

TEST_AUDIENCE = "test"
# Druh kontaktu pro každou skupinu příjemců; None = všechny kontakty.
_AUDIENCE_KINDS = {"all": None, "clubs": "club", "officials": "official"}

# Kolik posledních e-mailů ukazuje historie.
HISTORY_LIMIT = 50

# `pending`: odesílání začalo a výsledek neznáme (běží, spadlo spojení nebo server).
# `failed` je jediný stav, kdy e-mail jistě neodešel. `dry_run`: jen nanečisto.


class MailConflict(Exception):
    """E-mail teď poslat nejde: chybí zkouška, nebo už odešel."""


def audience_recipients(db: Session, audience: str) -> list[str]:
    """Adresy skupiny bez opakování - člen výboru může mít stejnou adresu jako klub."""
    kind = _AUDIENCE_KINDS[audience]
    rows = db.execute(
        text("""
        SELECT email FROM fuj_jmlp_contact
        WHERE :kind IS NULL OR kind = :kind
        ORDER BY kind DESC, sort_order, id
    """),
        {"kind": kind},
    ).scalars()
    unique: dict[str, str] = {}
    for email in rows:
        unique.setdefault(email.strip().lower(), email.strip())
    return list(unique.values())


def audience_counts(db: Session) -> dict[str, int]:
    return {audience: len(audience_recipients(db, audience)) for audience in _AUDIENCE_KINDS}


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


def _start_log(
    db: Session,
    *,
    audience: str,
    subject: str,
    body: str,
    reply_to: str,
    recipients: list[str],
    admin_id: int,
) -> int | None:
    """Zapíše začátek odesílání; None, když stejný e-mail už kontaktům odešel.

    Nerozhoduje, které skupině: skupiny se překrývají (kluby jsou i ve „všech“,
    člen výboru mívá adresu klubu), takže by ho někdo dostal dvakrát.
    Kontrola i zápis jsou jeden příkaz: dvojklik nebo opakovaný požadavek jde na
    jiný worker a dva oddělené příkazy by oba prošly. Zkušebních smí být kolik chce.
    """
    result = db.execute(
        text("""
        INSERT INTO fuj_jmlp_mail
          (audience, subject, body, reply_to, content_hash, recipients, refused, status, sent_by,
           created_at)
        SELECT :audience, :subject, :body, :reply_to, :hash, :recipients, '[]', 'pending', :admin_id, :now
        FROM DUAL
        WHERE :audience = :test OR NOT EXISTS (
          SELECT 1 FROM fuj_jmlp_mail
          WHERE audience <> :test AND content_hash = :hash AND status <> 'failed'
            AND (:dry_run OR status <> 'dry_run')
        )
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
            "test": TEST_AUDIENCE,
            "dry_run": mail_mode() == "dry_run",
        },
    )
    db.commit()
    return result.lastrowid if result.rowcount else None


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
    *,
    audience: str,
    subject: str,
    body: str,
    reply_to: str,
    recipients: list[str],
    admin_id: int,
    to: str | None = None,
) -> None:
    mode = mail_mode()
    if mode == "off":
        raise MailRejected("Odesílání e-mailů není na serveru nastavené.")
    mail_id = _start_log(
        db,
        audience=audience,
        subject=subject,
        body=body,
        reply_to=reply_to,
        recipients=recipients,
        admin_id=admin_id,
    )
    if mail_id is None:
        raise MailConflict("Stejný e-mail už kontaktům odešel, podívejte se do historie.")
    if mode == "dry_run":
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


def send_test(
    db: Session, *, subject: str, body: str, reply_to: str, email: str, admin_id: int
) -> None:
    """Zkušební e-mail na jednu adresu."""
    _deliver(
        db,
        audience=TEST_AUDIENCE,
        subject=subject,
        body=body,
        reply_to=reply_to,
        recipients=[email],
        admin_id=admin_id,
        to=email,
    )


def send_to_contacts(
    db: Session, *, subject: str, body: str, reply_to: str, audience: str, admin_id: int
) -> None:
    """Pošle e-mail skupině kontaktů. Stejný text musí mít za sebou zkušební odeslání."""
    recipients = audience_recipients(db, audience)
    if not recipients:
        raise MailConflict("V této skupině není žádný kontakt.")
    if not _was_tested(db, subject=subject, body=body, reply_to=reply_to):
        raise MailConflict("Nejdřív si tento text pošlete jako zkušební e-mail.")
    _deliver(
        db,
        audience=audience,
        subject=subject,
        body=body,
        reply_to=reply_to,
        recipients=recipients,
        admin_id=admin_id,
    )
