"""Správa kontaktů (výbor a kluby) pro stránku Kontakty a hromadné e-maily."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from ... import schemas
from ...database import get_db

router = APIRouter(prefix="/contacts", tags=["admin-contacts"])

_SELECT = "SELECT id, kind, name, position, email, sort_order FROM fuj_jmlp_contact"
# Jediné sloupce, které jde upravit; jen z nich se skládá SET.
_UPDATABLE_COLUMNS = ("kind", "name", "position", "email")


def _get_contact(db: Session, contact_id: int) -> schemas.AdminContact:
    row = db.execute(text(f"{_SELECT} WHERE id = :id"), {"id": contact_id}).first()
    if not row:
        raise HTTPException(status_code=404, detail="Kontakt nebyl nalezen")
    return schemas.AdminContact(**row._mapping)


@router.get("", response_model=list[schemas.AdminContact])
def list_contacts(db: Session = Depends(get_db)) -> list[schemas.AdminContact]:
    rows = db.execute(text(f"{_SELECT} ORDER BY kind DESC, sort_order, id")).fetchall()
    return [schemas.AdminContact(**row._mapping) for row in rows]


@router.post("", response_model=schemas.AdminContact)
def create_contact(
    payload: schemas.ContactCreate, db: Session = Depends(get_db)
) -> schemas.AdminContact:
    # Nový kontakt na konec své skupiny - pořadí výboru je na webu vidět.
    result = db.execute(
        text("""
        INSERT INTO fuj_jmlp_contact (kind, name, position, email, sort_order)
        SELECT :kind, :name, :position, :email, COALESCE(MAX(sort_order), 0) + 1
        FROM fuj_jmlp_contact WHERE kind = :kind
    """),
        payload.model_dump(),
    )
    db.commit()
    return _get_contact(db, result.lastrowid)


@router.put("/{contact_id}", response_model=schemas.AdminContact)
def update_contact(
    contact_id: int, payload: schemas.ContactUpdate, db: Session = Depends(get_db)
) -> schemas.AdminContact:
    current = _get_contact(db, contact_id)
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("kind", current.kind) != current.kind:
        # Přesun do jiné skupiny: na její konec, jako nový kontakt; klub funkci nemá.
        changes["sort_order"] = db.execute(
            text(
                "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM fuj_jmlp_contact WHERE kind = :kind"
            ),
            {"kind": changes["kind"]},
        ).scalar()
        if changes["kind"] == "club":
            changes["position"] = None
    columns = [column for column in (*_UPDATABLE_COLUMNS, "sort_order") if column in changes]
    if columns:
        assignments = ", ".join(f"{column} = :{column}" for column in columns)
        db.execute(
            text(f"UPDATE fuj_jmlp_contact SET {assignments} WHERE id = :id"),
            {**{column: changes[column] for column in columns}, "id": contact_id},
        )
        db.commit()
    return _get_contact(db, contact_id)


@router.delete("/{contact_id}")
def delete_contact(contact_id: int, db: Session = Depends(get_db)) -> dict[str, str]:
    _get_contact(db, contact_id)
    db.execute(text("DELETE FROM fuj_jmlp_contact WHERE id = :id"), {"id": contact_id})
    db.commit()
    return {"message": "Kontakt smazán"}
