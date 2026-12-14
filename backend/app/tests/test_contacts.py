"""Kontakty (výbor a kluby) z databáze: migrace 019 a veřejný GET /contacts."""

import pytest
from sqlalchemy import text

from app.database import engine
from app.migrations import INITIAL_CONTACTS, _m_contacts


def _add_contact(db, *, kind, name, email, position=None, sort_order=0):
    db.execute(
        text("""
        INSERT INTO fuj_jmlp_contact (kind, name, position, email, sort_order)
        VALUES (:kind, :name, :position, :email, :sort_order)
    """),
        {
            "kind": kind,
            "name": name,
            "position": position,
            "email": email,
            "sort_order": sort_order,
        },
    )
    db.commit()


def test_public_contacts_list_officials_in_order_and_clubs(client, db):
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz", sort_order=1)
    _add_contact(
        db,
        kind="official",
        name="Petra Zkušební",
        position="Soutěžní výbor",
        email="petra@example.com",
        sort_order=2,
    )
    _add_contact(
        db,
        kind="official",
        name="Jan Vzorový",
        position="Komisař soutěže",
        email="jan@example.com",
        sort_order=1,
    )

    response = client.get("/contacts")

    assert response.status_code == 200
    body = response.json()
    assert [official["name"] for official in body["officials"]] == [
        "Jan Vzorový",
        "Petra Zkušební",
    ]
    assert body["officials"][0] == {
        "name": "Jan Vzorový",
        "position": "Komisař soutěže",
        "email": "jan@example.com",
    }
    assert body["clubs"] == [
        {"name": "Lyžařský klub Testov", "position": None, "email": "klub@test.cz"}
    ]


def test_public_contacts_are_empty_lists_without_rows(client):
    response = client.get("/contacts")

    assert response.status_code == 200
    assert response.json() == {"officials": [], "clubs": []}


def test_contacts_migration_creates_the_table_and_seeds_it_once():
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE fuj_jmlp_contact"))

        for _ in range(2):  # podruhé nic nedělá
            _m_contacts(conn)

        counts = dict(
            conn.execute(
                text("SELECT kind, COUNT(*) FROM fuj_jmlp_contact GROUP BY kind")
            ).fetchall()
        )

    expected_officials = sum(1 for contact in INITIAL_CONTACTS if contact["kind"] == "official")
    assert counts == {
        "official": expected_officials,
        "club": len(INITIAL_CONTACTS) - expected_officials,
    }


# --------------------------------------------------------------------------
# Správa kontaktů v administraci
# --------------------------------------------------------------------------

ADMIN_URL = "/api/admin/contacts"


def _contact_rows(db):
    return db.execute(
        text("SELECT kind, name, position, email, sort_order FROM fuj_jmlp_contact ORDER BY id")
    ).fetchall()


def test_admin_contacts_require_an_admin(client, timekeeper_headers):
    # Bez tokenu FastAPI vrací 403 "Not authenticated" (viz test_admin_crud.py).
    assert client.get(ADMIN_URL).status_code == 403
    assert client.get(ADMIN_URL, headers=timekeeper_headers).status_code == 403


def test_admin_lists_every_contact_with_its_id(client, admin_headers, db):
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz", sort_order=1)

    response = client.get(ADMIN_URL, headers=admin_headers)

    assert response.status_code == 200
    [contact] = response.json()
    assert contact["id"] > 0
    assert {key: contact[key] for key in ("kind", "name", "position", "email")} == {
        "kind": "club",
        "name": "Lyžařský klub Testov",
        "position": None,
        "email": "klub@test.cz",
    }


def test_admin_creates_a_contact_at_the_end_of_its_group(client, admin_headers, db):
    _add_contact(db, kind="official", name="Jan Vzorový", email="jan@example.com", sort_order=4)
    # Klub s vyšším pořadím nesmí posunout konec výboru.
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz", sort_order=9)

    response = client.post(
        ADMIN_URL,
        headers=admin_headers,
        json={
            "kind": "official",
            "name": "  Petra Zkušební ",
            "position": "Soutěžní výbor",
            "email": " petra@example.com ",
        },
    )

    assert response.status_code == 200
    assert _contact_rows(db)[-1] == (
        "official",
        "Petra Zkušební",
        "Soutěžní výbor",
        "petra@example.com",
        5,
    )


def test_admin_cannot_save_a_contact_with_a_bad_email(client, admin_headers, db):
    response = client.post(
        ADMIN_URL,
        headers=admin_headers,
        json={"kind": "club", "name": "Lyžařský klub Testov", "email": "klub-test.cz"},
    )

    assert response.status_code == 422
    assert "e-mail" in response.text
    assert _contact_rows(db) == []


def test_admin_cannot_save_an_unknown_kind_or_empty_name(client, admin_headers):
    unknown_kind = client.post(
        ADMIN_URL,
        headers=admin_headers,
        json={"kind": "sponsor", "name": "X", "email": "x@test.cz"},
    )
    empty_name = client.post(
        ADMIN_URL, headers=admin_headers, json={"kind": "club", "name": "  ", "email": "x@test.cz"}
    )

    assert unknown_kind.status_code == 422
    assert empty_name.status_code == 422


def test_admin_updates_a_contact(client, admin_headers, db):
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz")
    contact_id = client.get(ADMIN_URL, headers=admin_headers).json()[0]["id"]

    response = client.put(
        f"{ADMIN_URL}/{contact_id}",
        headers=admin_headers,
        json={"name": "LK Testov", "email": "novy@test.cz"},
    )

    assert response.status_code == 200
    assert _contact_rows(db) == [("club", "LK Testov", None, "novy@test.cz", 0)]


def test_admin_deletes_a_contact(client, admin_headers, db):
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz")
    contact_id = client.get(ADMIN_URL, headers=admin_headers).json()[0]["id"]

    response = client.delete(f"{ADMIN_URL}/{contact_id}", headers=admin_headers)

    assert response.status_code == 200
    assert _contact_rows(db) == []


def test_admin_gets_404_for_a_missing_contact(client, admin_headers):
    assert (
        client.put(f"{ADMIN_URL}/999", headers=admin_headers, json={"name": "X"}).status_code == 404
    )
    assert client.delete(f"{ADMIN_URL}/999", headers=admin_headers).status_code == 404


@pytest.mark.parametrize("field", ["name", "email", "kind"])
def test_admin_cannot_clear_a_required_field(client, admin_headers, db, field):
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz")
    contact_id = client.get(ADMIN_URL, headers=admin_headers).json()[0]["id"]

    response = client.put(f"{ADMIN_URL}/{contact_id}", headers=admin_headers, json={field: None})

    assert response.status_code == 422
    assert _contact_rows(db) == [("club", "Lyžařský klub Testov", None, "klub@test.cz", 0)]


def test_admin_cannot_save_an_overlong_name(client, admin_headers, db):
    response = client.post(
        ADMIN_URL,
        headers=admin_headers,
        json={"kind": "club", "name": "X" * 161, "email": "x@test.cz"},
    )

    assert response.status_code == 422
    assert _contact_rows(db) == []


def test_moving_a_contact_to_the_committee_puts_it_last(client, admin_headers, db):
    _add_contact(db, kind="official", name="Jan Vzorový", email="jan@example.com", sort_order=3)
    _add_contact(db, kind="club", name="Lyžařský klub Testov", email="klub@test.cz", sort_order=17)
    club_id = next(
        contact["id"]
        for contact in client.get(ADMIN_URL, headers=admin_headers).json()
        if contact["kind"] == "club"
    )

    response = client.put(
        f"{ADMIN_URL}/{club_id}",
        headers=admin_headers,
        json={"kind": "official", "position": "Soutěžní výbor"},
    )

    assert response.status_code == 200
    assert (response.json()["kind"], response.json()["sort_order"]) == ("official", 4)


def test_moving_a_contact_to_the_clubs_drops_its_position(client, admin_headers, db):
    _add_contact(
        db, kind="official", name="Jan Vzorový", position="Komisař", email="jan@example.com"
    )
    contact_id = client.get(ADMIN_URL, headers=admin_headers).json()[0]["id"]

    response = client.put(f"{ADMIN_URL}/{contact_id}", headers=admin_headers, json={"kind": "club"})

    assert response.status_code == 200
    assert response.json()["position"] is None


def test_a_mail_only_contact_is_never_on_the_public_page(client, admin_headers):
    response = client.post(
        ADMIN_URL,
        headers=admin_headers,
        json={
            "kind": "other",
            "name": "Eva Zkušební",
            "position": "Rozhodčí",
            "email": "eva@test.cz",
        },
    )

    assert response.status_code == 200
    assert response.json()["position"] == "Rozhodčí"
    assert client.get("/contacts").json() == {"officials": [], "clubs": []}
