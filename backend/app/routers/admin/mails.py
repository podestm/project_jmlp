"""Hromadné e-maily kontaktům a jejich historie."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ... import models, schemas
from ...auth import get_current_admin
from ...database import get_db
from ...services import bulk_mail
from ...services.mailer import MailRejected, MailUnconfirmed, mail_mode

router = APIRouter(prefix="/mails", tags=["admin-mails"])


def _overview(db: Session) -> schemas.MailOverview:
    return schemas.MailOverview(
        mode=mail_mode(),
        audience_counts=bulk_mail.audience_counts(db),
        mails=bulk_mail.list_mails(db),
    )


def _run(send: Callable[[], None]) -> None:
    try:
        send()
    except bulk_mail.MailConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (MailRejected, MailUnconfirmed) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("", response_model=schemas.MailOverview)
def get_overview(db: Session = Depends(get_db)) -> schemas.MailOverview:
    return _overview(db)


@router.post("/test", response_model=schemas.MailOverview)
def send_test(
    payload: schemas.MailTest,
    db: Session = Depends(get_db),
    admin: models.AdminUser = Depends(get_current_admin),
) -> schemas.MailOverview:
    _run(lambda: bulk_mail.send_test(db, **payload.model_dump(), admin_id=admin.id))
    return _overview(db)


@router.post("", response_model=schemas.MailOverview)
def send_to_contacts(
    payload: schemas.MailToContacts,
    db: Session = Depends(get_db),
    admin: models.AdminUser = Depends(get_current_admin),
) -> schemas.MailOverview:
    _run(lambda: bulk_mail.send_to_contacts(db, **payload.model_dump(), admin_id=admin.id))
    return _overview(db)
