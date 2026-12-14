"""Hromadné e-maily kontaktům. SMTP server je vždy falešný, nic se neodesílá."""

import smtplib
from email import message_from_bytes, policy

import pytest
from sqlalchemy import text

from app.database import engine
from app.migrations import _m_mail
from app.services import bulk_mail, mailer
from app.services.mailer import build_message, format_html, format_plain

URL = "/api/admin/mails"
MAIL = {
    "subject": "Nová sezóna",
    "body": "Dobrý den,\n**první závod** je v lednu.",
    "reply_to": "odpovedi@example.com",
}
ME = "spravce@example.com"


class FakeSmtp:
    """Zaznamená odeslané zprávy; `on_send` a `on_login` umí vyhodit chybu nebo odmítnout adresy."""

    def __init__(self):
        self.sent = []
        self.on_login = lambda: None
        self.on_send = lambda recipients: {}
        self.on_quit = lambda: None
        self.encrypted = False

    def __call__(self, host, port, timeout):
        return self

    def starttls(self, context):
        self.encrypted = True

    def login(self, user, password):
        assert self.encrypted, "heslo nesmí jít nešifrovaně"
        self.on_login()

    def send_message(self, message, from_addr, to_addrs):
        refused = self.on_send(to_addrs)
        self.sent.append((message, from_addr, list(to_addrs)))
        return refused

    def quit(self):
        self.on_quit()

    def close(self):
        pass


@pytest.fixture(autouse=True)
def _no_mail_settings(monkeypatch):
    for name in (
        "SMTP_HOST",
        "SMTP_PORT",
        "SMTP_USER",
        "SMTP_PASSWORD",
        "MAIL_FROM",
        "MAIL_DRY_RUN",
    ):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def smtp(monkeypatch):
    fake = FakeSmtp()
    monkeypatch.setattr(mailer.smtplib, "SMTP", fake)
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_USER", "pohar@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "tajne")
    monkeypatch.setenv("MAIL_FROM", "Lyžařský pohár <pohar@example.com>")
    return fake


@pytest.fixture
def contacts(db):
    db.execute(
        text("""
        INSERT INTO fuj_jmlp_contact (kind, name, email, sort_order) VALUES
          ('official', 'Jan Vzorový', 'jan@example.com', 1),
          ('club', 'Ski klub Alfa', 'alfa@test.cz', 1),
          ('club', 'Ski klub Beta', 'JAN@example.com', 2),
          ('other', 'Eva Zkušební', 'eva@test.cz', 1)
    """)
    )
    db.commit()
    ids = db.execute(text("SELECT id FROM fuj_jmlp_contact ORDER BY id")).scalars().all()
    return dict(zip(("jan", "alfa", "beta", "eva"), ids, strict=True))


def _send_test(client, headers, **changes):
    return client.post(f"{URL}/test", json={**MAIL, "email": ME, **changes}, headers=headers)


def _send(client, headers, contact_ids, **changes):
    return client.post(URL, json={**MAIL, "contact_ids": contact_ids, **changes}, headers=headers)


def test_test_mail_goes_only_to_the_given_address(client, admin_headers, contacts, smtp):
    response = _send_test(client, admin_headers)

    assert response.status_code == 200
    ((message, sender, recipients),) = smtp.sent
    assert recipients == [ME]
    assert message["To"] == ME
    assert sender == "pohar@example.com"
    mail = response.json()["mails"][0]
    assert (mail["audience"], mail["status"], mail["recipients"]) == ("test", "sent", [ME])


def test_contacts_get_one_mail_and_do_not_see_each_other(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    response = _send(client, admin_headers, list(contacts.values()))

    assert response.status_code == 200
    message, _, recipients = smtp.sent[-1]
    # Člen výboru a klub sdílejí adresu - e-mail jde na ni jednou.
    assert recipients == ["jan@example.com", "alfa@test.cz", "eva@test.cz"]
    for address in recipients:
        assert address not in message.as_string()
    mail = response.json()["mails"][0]
    assert (mail["audience"], mail["status"]) == ("contacts", "sent")
    assert mail["recipients"] == recipients
    assert mail["sent_by"] == "Test admin"
    assert mail["created_at"].endswith("Z")


def test_replies_go_to_the_chosen_address(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)
    response = _send(client, admin_headers, list(contacts.values()))

    assert [message["Reply-To"] for message, _, _ in smtp.sent] == ["odpovedi@example.com"] * 2
    assert response.json()["mails"][0]["reply_to"] == "odpovedi@example.com"


def test_a_new_reply_address_has_to_be_tested(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    assert (
        _send(
            client, admin_headers, list(contacts.values()), reply_to="preklep@example.com"
        ).status_code
        == 409
    )


def test_a_new_reply_address_does_not_allow_sending_twice(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)
    _send(client, admin_headers, list(contacts.values()))
    _send_test(client, admin_headers, reply_to="jina@example.com")

    assert (
        _send(
            client, admin_headers, list(contacts.values()), reply_to="jina@example.com"
        ).status_code
        == 409
    )


def test_only_the_selected_contacts_and_extra_addresses_get_the_mail(
    client, admin_headers, contacts, smtp
):
    _send_test(client, admin_headers)

    response = _send(
        client,
        admin_headers,
        [contacts["alfa"], contacts["eva"]],
        extra_emails=["host@example.com", "ALFA@test.cz"],
    )

    assert response.status_code == 200
    assert smtp.sent[-1][2] == ["alfa@test.cz", "eva@test.cz", "host@example.com"]


def test_a_mail_without_recipients_is_rejected(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    assert _send(client, admin_headers, []).status_code == 409


def test_a_deleted_contact_is_not_skipped_silently(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    response = _send(client, admin_headers, [contacts["alfa"], 9999])

    assert response.status_code == 409
    assert len(smtp.sent) == 1


def test_contacts_are_not_mailed_before_a_test_of_the_same_text(
    client, admin_headers, contacts, smtp
):
    _send_test(client, admin_headers, body="Jiný text")

    response = _send(client, admin_headers, list(contacts.values()))

    assert response.status_code == 409
    assert len(smtp.sent) == 1


def test_who_already_got_the_mail_is_skipped_next_time(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)
    _send(client, admin_headers, [contacts["jan"]])

    response = _send(client, admin_headers, list(contacts.values()))

    assert response.status_code == 200
    # „beta“ má stejnou adresu jako „jan“, jen jinak velkými písmeny.
    assert smtp.sent[-1][2] == ["alfa@test.cz", "eva@test.cz"]
    assert response.json()["mails"][0]["recipients"] == ["alfa@test.cz", "eva@test.cz"]


def test_the_same_mail_is_not_sent_again_when_everyone_has_it(
    client, admin_headers, contacts, smtp
):
    _send_test(client, admin_headers)
    _send(client, admin_headers, list(contacts.values()))

    assert _send(client, admin_headers, list(contacts.values())).status_code == 409
    assert len(smtp.sent) == 2


def test_a_mail_waits_while_another_worker_is_choosing_recipients(
    client, admin_headers, contacts, smtp, monkeypatch
):
    monkeypatch.setattr(bulk_mail, "_SEND_LOCK_TIMEOUT_SECONDS", 0)
    _send_test(client, admin_headers)
    with engine.connect() as other_worker:
        assert other_worker.execute(text("SELECT GET_LOCK('jmlp_bulk_mail', 0)")).scalar() == 1
        assert _send(client, admin_headers, [contacts["alfa"]]).status_code == 409
        other_worker.execute(text("SELECT RELEASE_LOCK('jmlp_bulk_mail')"))

    assert _send(client, admin_headers, [contacts["alfa"]]).status_code == 200


def test_recipients_are_logged_before_another_worker_can_choose(
    client, admin_headers, contacts, smtp, monkeypatch
):
    _send_test(client, admin_headers)
    write_log = bulk_mail._start_log
    lock_owner = text("SELECT IS_USED_LOCK('jmlp_bulk_mail')")
    owners = []
    with engine.connect() as other_worker:

        def spy(*args, **kwargs):
            mail_id = write_log(*args, **kwargs)
            owners.append(other_worker.execute(lock_owner).scalar())
            return mail_id

        monkeypatch.setattr(bulk_mail, "_start_log", spy)
        _send(client, admin_headers, [contacts["alfa"]])
        owners.append(other_worker.execute(lock_owner).scalar())

    assert owners[0] is not None
    assert owners[1] is None


def test_a_rejected_mail_is_logged_and_can_be_sent_again(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    def wrong_password():
        raise smtplib.SMTPAuthenticationError(535, b"bad")

    smtp.on_login = wrong_password
    response = _send(client, admin_headers, list(contacts.values()))

    assert response.status_code == 503
    assert "heslo" in response.json()["detail"]
    mail = client.get(URL, headers=admin_headers).json()["mails"][0]
    assert mail["status"] == "failed"
    assert mail["error"] == response.json()["detail"]
    smtp.on_login = lambda: None
    assert _send(client, admin_headers, list(contacts.values())).status_code == 200


@pytest.mark.parametrize(
    "error",
    [
        smtplib.SMTPServerDisconnected("gone"),
        TimeoutError(),
        smtplib.SMTPDataError(-1, b"garbled"),
        smtplib.SMTPResponseException(500, "Line too long."),
    ],
)
def test_a_mail_with_an_unknown_result_is_not_sent_again(
    client, admin_headers, contacts, smtp, error
):
    _send_test(client, admin_headers)

    def drop_connection(recipients):
        raise error

    smtp.on_send = drop_connection
    assert _send(client, admin_headers, list(contacts.values())).status_code == 503
    smtp.on_send = lambda recipients: {}

    assert _send(client, admin_headers, [contacts["alfa"]]).status_code == 409
    mail = client.get(URL, headers=admin_headers).json()["mails"][0]
    assert mail["status"] == "pending"
    assert "není jisté" in mail["error"]


def test_a_refused_message_can_be_sent_again(client, admin_headers, contacts, smtp):
    _send_test(client, admin_headers)

    def refuse(recipients):
        raise smtplib.SMTPDataError(554, b"spam")

    smtp.on_send = refuse
    assert _send(client, admin_headers, list(contacts.values())).status_code == 503
    smtp.on_send = lambda recipients: {}

    assert _send(client, admin_headers, list(contacts.values())).status_code == 200


def test_a_password_with_diacritics_is_reported_and_not_logged(client, admin_headers, smtp, caplog):
    def encode_password():
        "tajné".encode("ascii")

    smtp.on_login = encode_password

    response = _send_test(client, admin_headers)

    assert response.status_code == 503
    assert "diakritiku" in response.json()["detail"]
    assert "\\xe9" not in caplog.text


def test_refused_addresses_are_listed(client, admin_headers, contacts, db, smtp):
    db.execute(
        text("""
        INSERT INTO fuj_jmlp_contact (kind, name, email, sort_order)
        VALUES ('club', 'Ski klub Háček', 'háček@test.cz', 3)
    """)
    )
    db.commit()
    ids = db.execute(text("SELECT id FROM fuj_jmlp_contact")).scalars().all()
    _send_test(client, admin_headers)
    smtp.on_send = lambda recipients: {"alfa@test.cz": (550, b"unknown user")}

    response = _send(client, admin_headers, list(ids))

    assert response.status_code == 200
    assert "háček@test.cz" not in smtp.sent[-1][2]
    mail = response.json()["mails"][0]
    assert mail["status"] == "sent"
    assert sorted(mail["refused"]) == ["alfa@test.cz", "háček@test.cz"]
    # Kdo ho nedostal, tomu jde poslat znovu.
    smtp.on_send = lambda recipients: {}
    assert _send(client, admin_headers, [contacts["alfa"]]).status_code == 200


def test_an_error_on_goodbye_does_not_undo_a_sent_mail(client, admin_headers, smtp):
    def drop_connection():
        raise smtplib.SMTPServerDisconnected("gone")

    smtp.on_quit = drop_connection

    assert _send_test(client, admin_headers).json()["mails"][0]["status"] == "sent"


def test_dry_run_sends_nothing_even_with_a_mailbox(
    client, admin_headers, contacts, smtp, monkeypatch
):
    monkeypatch.setenv("MAIL_DRY_RUN", "1")
    _send_test(client, admin_headers)

    response = _send(client, admin_headers, list(contacts.values()))

    assert response.status_code == 200
    assert response.json()["mode"] == "dry_run"
    assert [mail["status"] for mail in response.json()["mails"]] == ["dry_run", "dry_run"]
    assert smtp.sent == []


def test_a_dry_run_does_not_count_once_mails_are_live(
    client, admin_headers, contacts, smtp, monkeypatch
):
    monkeypatch.setenv("MAIL_DRY_RUN", "1")
    _send_test(client, admin_headers)
    _send(client, admin_headers, list(contacts.values()))
    monkeypatch.delenv("MAIL_DRY_RUN")

    assert _send(client, admin_headers, list(contacts.values())).status_code == 409
    _send_test(client, admin_headers)
    assert _send(client, admin_headers, list(contacts.values())).status_code == 200


def test_without_a_mailbox_nothing_is_sent_or_logged(client, admin_headers):
    response = _send_test(client, admin_headers)

    assert response.status_code == 503
    assert client.get(URL, headers=admin_headers).json()["mails"] == []


@pytest.mark.parametrize(
    "changes",
    [
        {"subject": "  "},
        {"subject": "x" * 161},
        {"body": "\n"},
        {"body": "x" * 20_001},
        {"email": "bez-zavinace"},
        {"reply_to": ""},
        {"reply_to": "jiří@example.com"},
        {"reply_to": "a,b@example.com"},
    ],
)
def test_an_invalid_mail_is_rejected(client, admin_headers, smtp, changes):
    assert _send_test(client, admin_headers, **changes).status_code == 422
    assert smtp.sent == []


@pytest.mark.parametrize(
    "extra_emails", [["bez-zavinace"], ["a,b@example.com"], ["x@example.com"] * 51]
)
def test_invalid_extra_addresses_are_rejected(client, admin_headers, smtp, extra_emails):
    assert _send(client, admin_headers, [], extra_emails=extra_emails).status_code == 422


def test_a_line_break_in_the_subject_cannot_add_a_header(client, admin_headers, smtp):
    _send_test(client, admin_headers, subject="Ahoj\r\nBcc: nekdo@example.com")

    message = smtp.sent[0][0]
    assert str(message["Subject"]) == "Ahoj Bcc: nekdo@example.com"
    assert message["Bcc"] is None


def test_only_an_admin_can_send_mail(client, timekeeper_headers, smtp):
    assert client.get(URL).status_code == 403
    assert _send_test(client, {}).status_code == 403
    assert client.get(URL, headers=timekeeper_headers).status_code == 403
    assert _send_test(client, timekeeper_headers).status_code == 403
    assert _send(client, timekeeper_headers, [1]).status_code == 403
    assert smtp.sent == []


@pytest.mark.parametrize("words", range(1, 24))
def test_a_czech_mail_survives_the_trip(words):
    """EmailMessage při zalomení předmětu ztrácela mezery mezi slovy."""
    vocabulary = "- v Ski v 2027 začíná sezóna začíná na první první v závod Brno".split()
    subject = " ".join((vocabulary * 2)[:words])
    sender = "Jihomoravský lyžařský pohár <pohar@example.com>"

    raw = build_message(
        sender=sender, to=sender, reply_to=ME, subject=subject, body="**Žluťoučký** kůň"
    )

    received = message_from_bytes(raw.as_bytes(), policy=policy.default)
    assert received["Subject"] == subject
    assert received["From"].addresses[0].display_name == "Jihomoravský lyžařský pohár"
    assert received.get_body(("plain",)).get_content().strip() == "Žluťoučký kůň"
    assert "<strong>Žluťoučký</strong> kůň" in received.get_body(("html",)).get_content()


def test_formatting_matches_the_news_and_escapes_html():
    assert format_html("**a** *b*\n<script>") == (
        "<strong>a</strong> <em>b</em><br>\n&lt;script&gt;"
    )
    assert format_plain("**a** *b*") == "a b"


def test_migration_creates_the_table_once(client, admin_headers):
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE fuj_jmlp_mail"))
        _m_mail(conn)
        _m_mail(conn)

    assert client.get(URL, headers=admin_headers).json()["mails"] == []


def test_migration_adds_the_reply_address_to_the_first_version(client, admin_headers):
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE fuj_jmlp_mail DROP COLUMN reply_to"))
        _m_mail(conn)

    assert client.get(URL, headers=admin_headers).status_code == 200
