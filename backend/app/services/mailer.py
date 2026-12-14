"""Odeslání e-mailu přes SMTP schránky poháru (nastavení viz backend/smtp.example)."""

import html
import logging
import os
import re
import smtplib
import ssl
from dataclasses import dataclass
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, formatdate, make_msgid, parseaddr

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 20


class MailRejected(Exception):
    """E-mail prokazatelně nikomu neodešel; odeslání jde bezpečně opakovat."""


class MailUnconfirmed(Exception):
    """Spojení spadlo během odesílání: server mohl e-mail přijmout, i když to nepotvrdil."""


@dataclass(frozen=True)
class SmtpSettings:
    host: str
    port: int
    user: str
    password: str
    sender: str


def is_dry_run() -> bool:
    """Testovací web: všechno proběhne jako naostro, jen se nic neodešle."""
    return os.getenv("MAIL_DRY_RUN", "").strip().lower() in {"1", "true", "yes", "on"}


def smtp_settings() -> SmtpSettings | None:
    """Nastavení schránky z prostředí, nebo None, když není úplné."""
    host = os.getenv("SMTP_HOST", "").strip()
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    if not (host and user and password):
        return None
    return SmtpSettings(
        host=host,
        port=int(os.getenv("SMTP_PORT", "").strip() or 587),
        user=user,
        password=password,
        sender=os.getenv("MAIL_FROM", "").strip() or user,
    )


def mail_mode() -> str:
    """`dry_run` (jen nanečisto) | `live` (odesílá) | `off` (schránka není nastavená)."""
    # Nanečisto má přednost: test nesmí nic poslat, ani kdyby tam někdo schránku nastavil.
    if is_dry_run():
        return "dry_run"
    return "live" if smtp_settings() else "off"


_BOLD = re.compile(r"\*\*(.*?)\*\*")
_ITALIC = re.compile(r"\*(.*?)\*")


def format_html(body: str) -> str:
    """Stejné formátování jako u aktualit (`formatText` ve frontend/src/utils/text.js)."""
    escaped = html.escape(body, quote=True)
    formatted = _ITALIC.sub(r"<em>\1</em>", _BOLD.sub(r"<strong>\1</strong>", escaped))
    return formatted.replace("\n", "<br>\n")


def format_plain(body: str) -> str:
    """Textová podoba e-mailu: bez hvězdiček, které by příjemce viděl jako znaky."""
    return _ITALIC.sub(r"\1", _BOLD.sub(r"\1", body))


def build_message(*, sender: str, to: str, reply_to: str, subject: str, body: str) -> MIMEMultipart:
    """Sestaví e-mail v textové i HTML podobě."""
    # Ne EmailMessage: ta při zalomení dlouhého předmětu s diakritikou ztrácí mezery.
    message = MIMEMultipart("alternative")
    message["From"] = formataddr(parseaddr(sender))
    message["To"] = formataddr(parseaddr(to))
    message["Reply-To"] = reply_to
    message["Subject"] = Header(subject, "utf-8")
    message["Date"] = formatdate(localtime=False)
    # Bez domény by make_msgid do hlavičky napsal jméno kontejneru.
    message["Message-ID"] = make_msgid(domain=parseaddr(sender)[1].rpartition("@")[2])
    message.attach(MIMEText(format_plain(body), "plain", "utf-8"))
    document = (
        '<!DOCTYPE html><html lang="cs"><body style="font-family: Arial, sans-serif; '
        f'font-size: 16px; line-height: 1.5">{format_html(body)}</body></html>'
    )
    message.attach(MIMEText(document, "html", "utf-8"))
    return message


def _connect(settings: SmtpSettings) -> smtplib.SMTP:
    smtp = smtplib.SMTP(settings.host, settings.port, timeout=TIMEOUT_SECONDS)
    try:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(settings.user, settings.password)
    except BaseException:
        smtp.close()
        raise
    return smtp


def _is_rejection(exc: Exception) -> bool:
    """Server e-mail srozumitelně odmítl. Cokoli jiného (i nečitelná odpověď) je nejistota."""
    if isinstance(exc, smtplib.SMTPDataError):
        return exc.smtp_code >= 400
    return isinstance(
        exc, smtplib.SMTPSenderRefused | smtplib.SMTPHeloError | smtplib.SMTPNotSupportedError
    )


def send_mail(
    *, subject: str, body: str, recipients: list[str], reply_to: str, to: str | None = None
) -> set[str]:
    """Pošle jeden e-mail všem příjemcům a vrátí adresy, které server odmítl.

    Příjemci jsou jen v obálce (skrytá kopie), navzájem se nevidí. V hlavičce
    „Komu“ je `to`, jinak sám odesílatel. Odpověď jde na `reply_to`, ne do schránky
    poháru.

    Do logu nejdou adresy ani text výjimky - SMTP chyby adresy příjemců obsahují.
    """
    settings = smtp_settings()
    if settings is None:
        raise MailRejected("Odesílání e-mailů není na serveru nastavené.")
    # Adresu s diakritikou server bez SMTPUTF8 odmítne i s celým e-mailem - vyřadit předem.
    deliverable = [address for address in recipients if address.isascii()]
    refused = set(recipients) - set(deliverable)
    if not deliverable:
        raise MailRejected("Žádná z adres není platná.")
    message = build_message(
        sender=settings.sender,
        to=to or settings.sender,
        reply_to=reply_to,
        subject=subject,
        body=body,
    )

    try:
        smtp = _connect(settings)
    except smtplib.SMTPAuthenticationError as exc:
        logger.error("SMTP: přihlášení odmítnuto (kód %s)", exc.smtp_code)
        raise MailRejected(
            "Přihlášení ke schránce se nepodařilo, zkontrolujte heslo na serveru."
        ) from None
    except UnicodeError:
        # smtplib umí jen ASCII heslo; text výjimky by do logu vypsal jeho kus.
        logger.error("SMTP: přihlašovací údaje obsahují diakritiku")
        raise MailRejected("Heslo ke schránce na serveru nesmí obsahovat diakritiku.") from None
    except (smtplib.SMTPException, OSError) as exc:
        logger.error("SMTP: spojení se nezdařilo (%s)", type(exc).__name__)
        raise MailRejected("Poštovní server neodpovídá, zkuste to za chvíli.") from None

    try:
        refused |= set(smtp.send_message(message, parseaddr(settings.sender)[1], deliverable))
    except smtplib.SMTPRecipientsRefused:
        logger.error("SMTP: server odmítl všech %s adres", len(deliverable))
        raise MailRejected("Poštovní server odmítl všechny adresy.") from None
    except (smtplib.SMTPException, OSError) as exc:
        if _is_rejection(exc):
            logger.error("SMTP: e-mail odmítnut (%s)", type(exc).__name__)
            raise MailRejected("Poštovní server e-mail odmítl.") from None
        logger.error("SMTP: výsledek odeslání není jistý (%s)", type(exc).__name__)
        raise MailUnconfirmed(
            "Spojení s poštovním serverem spadlo, není jisté, jestli e-mail odešel."
        ) from None
    finally:
        # E-mail už je předaný (nebo odmítnutý); chyba při loučení na tom nic nemění.
        try:
            smtp.quit()
        except (smtplib.SMTPException, OSError):
            smtp.close()
    return refused
