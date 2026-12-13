"""Kontakty (výbor a kluby) z databáze: migrace 019 a veřejný GET /contacts."""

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
