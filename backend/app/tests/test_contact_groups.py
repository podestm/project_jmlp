"""Skupiny kontaktů pro hromadné e-maily."""

import pytest
from sqlalchemy import text

from app.database import engine
from app.migrations import _m_contact_group

URL = "/api/admin/contact-groups"


@pytest.fixture
def contact_ids(db):
    db.execute(
        text("""
        INSERT INTO fuj_jmlp_contact (kind, name, email, sort_order) VALUES
          ('official', 'Jan Vzorový', 'jan@example.com', 1),
          ('other', 'Eva Zkušební', 'eva@test.cz', 1)
    """)
    )
    db.commit()
    return list(db.execute(text("SELECT id FROM fuj_jmlp_contact ORDER BY id")).scalars())


def test_a_group_is_created_changed_and_deleted(client, admin_headers, contact_ids):
    created = client.post(
        URL, json={"name": " Pořadatelé ", "contact_ids": contact_ids}, headers=admin_headers
    )
    assert created.status_code == 200
    (group,) = created.json()
    assert (group["name"], group["contact_ids"]) == ("Pořadatelé", contact_ids)

    updated = client.put(
        f"{URL}/{group['id']}",
        json={"name": "Trenéři", "contact_ids": contact_ids[:1]},
        headers=admin_headers,
    )
    assert updated.json() == [
        {"id": group["id"], "name": "Trenéři", "contact_ids": contact_ids[:1]}
    ]

    assert client.delete(f"{URL}/{group['id']}", headers=admin_headers).json() == []
    assert client.get(URL, headers=admin_headers).json() == []


def test_a_deleted_contact_leaves_its_groups(client, admin_headers, contact_ids):
    client.post(URL, json={"name": "Pořadatelé", "contact_ids": contact_ids}, headers=admin_headers)

    client.delete(f"/api/admin/contacts/{contact_ids[0]}", headers=admin_headers)

    assert client.get(URL, headers=admin_headers).json()[0]["contact_ids"] == contact_ids[1:]


def test_an_unknown_contact_is_not_saved(client, admin_headers, contact_ids):
    response = client.post(
        URL, json={"name": "Pořadatelé", "contact_ids": [9999]}, headers=admin_headers
    )

    assert response.json()[0]["contact_ids"] == []


def test_two_groups_cannot_share_a_name(client, admin_headers):
    client.post(URL, json={"name": "Pořadatelé", "contact_ids": []}, headers=admin_headers)
    groups = client.post(
        URL, json={"name": "Trenéři", "contact_ids": []}, headers=admin_headers
    ).json()
    trainers = next(group for group in groups if group["name"] == "Trenéři")
    taken = {"name": "pořadatelé", "contact_ids": []}

    assert client.post(URL, json=taken, headers=admin_headers).status_code == 409
    assert (
        client.put(f"{URL}/{trainers['id']}", json=taken, headers=admin_headers).status_code == 409
    )


@pytest.mark.parametrize("name", ["  ", "x" * 81])
def test_an_invalid_group_name_is_rejected(client, admin_headers, name):
    response = client.post(URL, json={"name": name, "contact_ids": []}, headers=admin_headers)

    assert response.status_code == 422


def test_a_missing_group_is_not_found(client, admin_headers):
    body = {"name": "Pořadatelé", "contact_ids": []}

    assert client.put(f"{URL}/99", json=body, headers=admin_headers).status_code == 404
    assert client.delete(f"{URL}/99", headers=admin_headers).status_code == 404


def test_only_an_admin_manages_groups(client, timekeeper_headers):
    body = {"name": "Pořadatelé", "contact_ids": []}

    assert client.get(URL).status_code == 403
    for response in (
        client.get(URL, headers=timekeeper_headers),
        client.post(URL, json=body, headers=timekeeper_headers),
        client.put(f"{URL}/1", json=body, headers=timekeeper_headers),
        client.delete(f"{URL}/1", headers=timekeeper_headers),
    ):
        assert response.status_code == 403


def test_migration_creates_the_table_once(client, admin_headers):
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE fuj_jmlp_contact_group"))
        _m_contact_group(conn)
        _m_contact_group(conn)

    assert client.get(URL, headers=admin_headers).json() == []
