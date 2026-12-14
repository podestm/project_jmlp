"""Skupiny kontaktů pro hromadné e-maily. Každá změna vrací celý aktuální seznam."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ... import schemas
from ...database import get_db
from ...services import contact_groups
from ...services.contact_groups import GroupNameTaken, GroupNotFound

router = APIRouter(prefix="/contact-groups", tags=["admin-contact-groups"])


@router.get("", response_model=list[schemas.ContactGroup])
def list_groups(db: Session = Depends(get_db)) -> list[schemas.ContactGroup]:
    return contact_groups.list_groups(db)


@router.post("", response_model=list[schemas.ContactGroup])
def create_group(
    payload: schemas.ContactGroupWrite, db: Session = Depends(get_db)
) -> list[schemas.ContactGroup]:
    try:
        contact_groups.create_group(db, payload)
    except GroupNameTaken as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return contact_groups.list_groups(db)


@router.put("/{group_id}", response_model=list[schemas.ContactGroup])
def update_group(
    group_id: int, payload: schemas.ContactGroupWrite, db: Session = Depends(get_db)
) -> list[schemas.ContactGroup]:
    try:
        contact_groups.update_group(db, group_id, payload)
    except GroupNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except GroupNameTaken as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return contact_groups.list_groups(db)


@router.delete("/{group_id}", response_model=list[schemas.ContactGroup])
def delete_group(group_id: int, db: Session = Depends(get_db)) -> list[schemas.ContactGroup]:
    try:
        contact_groups.delete_group(db, group_id)
    except GroupNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return contact_groups.list_groups(db)
