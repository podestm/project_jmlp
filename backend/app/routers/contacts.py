from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from .. import schemas
from ..database import get_db

router = APIRouter(prefix="/contacts", tags=["contacts"])


@router.get("", response_model=schemas.PublicContacts)
def list_contacts(db: Session = Depends(get_db)) -> schemas.PublicContacts:
    """Výbor a kluby pro stránku Kontakty, seřazené podle sort_order."""
    rows = db.execute(
        text("""
        SELECT kind, name, position, email
        FROM fuj_jmlp_contact
        WHERE kind IN ('official', 'club')
        ORDER BY sort_order, id
    """)
    ).fetchall()
    contacts = {"official": [], "club": []}
    for row in rows:
        contacts[row.kind].append(
            schemas.PublicContact(name=row.name, position=row.position, email=row.email)
        )
    return schemas.PublicContacts(officials=contacts["official"], clubs=contacts["club"])
