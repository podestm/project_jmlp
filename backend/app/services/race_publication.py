"""Kdy smí publikovaný závod zpátky do konceptu."""

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..models import AttachmentOwner, AttachmentRole


def has_start_list(db: Session, race_id: int) -> bool:
    """Má závod na serveru startovku? Počítají se i vyřazení, mohou mít naměřené časy."""
    row = db.execute(
        text("SELECT 1 FROM fuj_jmlp_race_start_list WHERE race_id = :race_id LIMIT 1"),
        {"race_id": race_id},
    ).first()
    return row is not None


def has_results_document(db: Session, race_id: int) -> bool:
    row = db.execute(
        text("""
            SELECT 1 FROM fuj_jmlp_attachment
            WHERE owner_type = :owner_type AND owner_id = :race_id AND role = :role
            LIMIT 1
        """),
        {
            "owner_type": AttachmentOwner.race.value,
            "race_id": race_id,
            "role": AttachmentRole.vysledky.value,
        },
    ).first()
    return row is not None


def ensure_can_become_draft(db: Session, race_id: int) -> None:
    """ValueError, když se závod už měří nebo má výsledky.

    Stažení z webu by lidem vzalo výsledky a závod by vypadl z pořadí poháru
    uprostřed sezóny.
    """
    if has_start_list(db, race_id) or has_results_document(db, race_id):
        raise ValueError("Závod má startovní listinu nebo výsledky, do konceptu ho vrátit nejde.")
