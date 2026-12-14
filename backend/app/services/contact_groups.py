"""Pojmenované skupiny kontaktů pro výběr příjemců hromadného e-mailu.

Členové jsou seznam ID v jednom sloupci: MyISAM nemá transakce a takhle se
skupina uloží jedním příkazem, nikdy napůl. Smazaný kontakt v seznamu zůstane
a při čtení se vynechá.
"""

import json

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import schemas


class GroupNotFound(Exception):
    """Skupina neexistuje."""


class GroupNameTaken(Exception):
    """Skupina s tímto názvem už existuje."""


def _existing_contact_ids(db: Session) -> set[int]:
    return set(db.execute(text("SELECT id FROM fuj_jmlp_contact")).scalars())


def list_groups(db: Session) -> list[schemas.ContactGroup]:
    existing = _existing_contact_ids(db)
    rows = db.execute(
        text("SELECT id, name, contact_ids FROM fuj_jmlp_contact_group ORDER BY name")
    )
    return [
        schemas.ContactGroup(
            id=row.id,
            name=row.name,
            contact_ids=[id_ for id_ in json.loads(row.contact_ids) if id_ in existing],
        )
        for row in rows
    ]


def _require_group(db: Session, group_id: int) -> None:
    if not db.execute(
        text("SELECT id FROM fuj_jmlp_contact_group WHERE id = :id"), {"id": group_id}
    ).first():
        raise GroupNotFound("Skupina nebyla nalezena")


def _write_params(db: Session, group: schemas.ContactGroupWrite) -> dict[str, str]:
    members = sorted(set(group.contact_ids) & _existing_contact_ids(db))
    return {"name": group.name, "contact_ids": json.dumps(members)}


def create_group(db: Session, group: schemas.ContactGroupWrite) -> None:
    params = _write_params(db, group)
    try:
        db.execute(
            text("""
            INSERT INTO fuj_jmlp_contact_group (name, contact_ids) VALUES (:name, :contact_ids)
        """),
            params,
        )
    except IntegrityError:
        db.rollback()
        raise GroupNameTaken("Skupina s tímto názvem už existuje.") from None
    db.commit()


def update_group(db: Session, group_id: int, group: schemas.ContactGroupWrite) -> None:
    _require_group(db, group_id)
    params = _write_params(db, group)
    try:
        db.execute(
            text("""
            UPDATE fuj_jmlp_contact_group SET name = :name, contact_ids = :contact_ids
            WHERE id = :id
        """),
            {**params, "id": group_id},
        )
    except IntegrityError:
        db.rollback()
        raise GroupNameTaken("Skupina s tímto názvem už existuje.") from None
    db.commit()


def delete_group(db: Session, group_id: int) -> None:
    _require_group(db, group_id)
    db.execute(text("DELETE FROM fuj_jmlp_contact_group WHERE id = :id"), {"id": group_id})
    db.commit()
