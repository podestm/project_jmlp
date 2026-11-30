"""Nepublikovaný závod (koncept) existuje jen v administraci.

Rozpracovaný závod nesmí být na webu k nalezení ani přes přímý odkaz podle id
a časomíra ho ve výběru nenabízí. Skrývá ho až obrazovka výběru, ne server: závod,
který má notebook rozdělaný, by jinak zmizel i s přístupem k měření.
"""

from datetime import date
from pathlib import Path

import pytest
from sqlalchemy import text

from app import models
from app.database import engine
from app.migrations import _column_exists, _m_race_published
from app.services.standings import season_finished, season_standings

SEASON_ID = 2098
RACE_DATE = date(2099, 1, 31)
# DEFAULT 0 schválně: kdyby migrace nedoběhla, test hodnoty nesmí projít.
_RESTORE_COLUMN = "ALTER TABLE fuj_jmlp_race ADD COLUMN published TINYINT(1) NOT NULL DEFAULT 0"


def _create_race(db, *, published: bool = False, **fields) -> models.Race:
    values = {
        "race_nr": "JMLP2098-01",
        "datum": RACE_DATE,
        "season_id": SEASON_ID,
        "closed": False,
        "registration": True,
        "race_method_id": 1,
        "published": published,
    }
    race = models.Race(**{**values, **fields})
    db.add(race)
    db.commit()
    db.refresh(race)
    return race


def _create_start_list_entry(db, race: models.Race, **fields) -> None:
    category = models.Category(
        name="U10",
        display_name="Přípravka dívky",
        min_birth_year=2090,
        max_birth_year=2092,
        sex=2,
        active=True,
    )
    racer = models.Racer(name="Testa", surname="Zkušební", year=2091, sex=2)
    db.add_all([category, racer])
    db.commit()
    db.add(
        models.StartListEntry(
            race_id=race.id,
            racer_id=racer.id,
            start_number=1,
            racer_name="Testa",
            racer_surname="Zkušební",
            racer_year=2091,
            racer_sex=2,
            category_id=category.id,
            category_name="U10",
            **fields,
        )
    )
    db.commit()


def _attach_document(db, race: models.Race, role: str, path: Path) -> None:
    path.write_bytes(b"%PDF-1.4")
    file = models.File(
        original_filename="propozice.pdf",
        filename=path.name,
        file_path=str(path),
        file_size=8,
        mime_type="application/pdf",
        file_type=models.FileTypeEnum.propozice,
    )
    db.add(file)
    db.commit()
    db.add(
        models.Attachment(
            owner_type="race", owner_id=race.id, role=role, file_id=file.id, published=True
        )
    )
    db.commit()


# --- veřejný web -----------------------------------------------------------


@pytest.mark.parametrize("published", [True, False])
def test_public_calendar_lists_only_published_races(client, db, published):
    _create_race(db, published=published)

    races = client.get("/races/").json()

    assert len(races) == (1 if published else 0)


@pytest.mark.parametrize(
    "path",
    ["/races/{id}", "/races/{id}/registrations", "/seo/preview/zavod/{id}"],
)
def test_draft_race_is_not_reachable_by_id(client, db, path):
    race = _create_race(db)

    assert client.get(path.format(id=race.id)).status_code == 404


@pytest.mark.parametrize(("role", "path"), [("propozice", "proposition"), ("vysledky", "results")])
@pytest.mark.parametrize(("published", "status"), [(True, 200), (False, 404)])
def test_documents_of_a_draft_cannot_be_downloaded(
    client, db, tmp_path, role, path, published, status
):
    race = _create_race(db, published=published)
    _attach_document(db, race, role, tmp_path / "dokument.pdf")

    assert client.get(f"/races/{race.id}/{path}").status_code == status


@pytest.mark.parametrize("draft_season", [2097, 2099])
def test_draft_does_not_move_the_current_season(client, db, monkeypatch, draft_season):
    """Bez označené sezóny rozhodují závody - koncept by vyprázdnil kalendář webu."""
    monkeypatch.setattr("app.routers.races.get_current_season_id", lambda: 2097)
    _create_race(db, published=True, season_id=2096)
    _create_race(db, season_id=draft_season, race_nr=f"JMLP{draft_season}-01")

    season = client.get("/races/season/current").json()

    assert season["current_season_id"] == 2096


@pytest.mark.parametrize("path", ["/registrations/", "/races/{id}/register"])
def test_draft_race_accepts_no_public_registration(client, db, path):
    race = _create_race(db, registration=True)
    payload = {
        "race_id": race.id,
        "racer_name": "Testa",
        "racer_surname": "Zkušební",
        "racer_year": 2015,
        "racer_sex": 2,
        "club_request_note": "SK Test",
    }

    response = client.post(path.format(id=race.id), json=payload)

    assert response.status_code == 404
    assert db.execute(text("SELECT COUNT(*) FROM fuj_jmlp_racer")).scalar() == 0


@pytest.mark.parametrize("path", ["/races/live", "/races/live/status"])
@pytest.mark.parametrize(("published", "status"), [(True, 200), (False, 404)])
def test_live_broadcast_of_a_draft_is_not_public(client, db, path, published, status):
    _create_race(db, published=published, is_live=True)

    assert client.get(path).status_code == status


@pytest.mark.parametrize("published", [True, False])
def test_public_standings_count_only_published_races(client, db, published):
    db.add(
        models.Season(
            year_start=SEASON_ID, year_end=SEASON_ID + 1, edition=92, name="Test", is_current=False
        )
    )
    db.commit()
    race = _create_race(db, published=published)
    _create_start_list_entry(db, race, time1=40.0, time_sum=40.0)

    data = client.get(f"/season-results/{SEASON_ID}/standings").json()

    assert len(data["races"]) == (1 if published else 0)


@pytest.mark.parametrize("published", [True, False])
def test_sitemap_contains_only_published_races(client, db, published):
    race = _create_race(db, published=published)

    response = client.get("/sitemap.xml")

    assert response.status_code == 200
    assert (f"/zavod/{race.id}" in response.text) is published


# --- časomíra --------------------------------------------------------------


@pytest.mark.parametrize("published", [True, False])
def test_timekeeper_list_marks_drafts(client, db, timekeeper_headers, published):
    """Koncept skrývá až výběr závodu - notebook k němu může mít neodeslaná data."""
    _create_race(db, published=published)

    races = client.get("/api/timekeeper/races", headers=timekeeper_headers).json()

    assert [(r["published"], r["has_start_list"]) for r in races] == [(published, False)]


@pytest.mark.parametrize("excluded", [False, True])
def test_timekeeper_list_says_whether_a_race_has_a_start_list(
    client, db, timekeeper_headers, excluded
):
    race = _create_race(db)
    _create_start_list_entry(db, race, excluded=excluded)

    races = client.get("/api/timekeeper/races", headers=timekeeper_headers).json()

    assert [r["has_start_list"] for r in races] == [True]


def test_live_toggle_of_a_draft_does_not_end_another_broadcast(client, db, timekeeper_headers):
    """Přepnutí mohlo čekat v offline frontě a dorazit až po odpublikování."""
    live = _create_race(db, published=True, is_live=True)
    draft = _create_race(db, race_nr="JMLP2098-02")

    response = client.put(f"/api/timekeeper/races/{draft.id}/live", headers=timekeeper_headers)

    assert response.status_code == 200
    assert response.json()["is_live"] is False
    assert client.get("/races/live/status").json()["race_id"] == live.id


def test_publishing_after_a_live_toggle_of_the_draft_starts_no_broadcast(
    client, db, admin_headers, timekeeper_headers
):
    race = _create_race(db)

    client.put(f"/api/timekeeper/races/{race.id}/live", headers=timekeeper_headers)
    client.put(f"/api/admin/races/{race.id}", json={"published": True}, headers=admin_headers)

    assert client.get("/races/live/status").status_code == 404


def test_timekeeper_can_still_open_a_draft_by_id(client, db, timekeeper_headers):
    """Rozpracovaný závod vybraný v notebooku se odpublikováním nesmí zavřít."""
    race = _create_race(db)

    response = client.get(f"/api/timekeeper/races/{race.id}/detail", headers=timekeeper_headers)

    assert response.status_code == 200


def test_timekeeper_standings_do_not_report_a_draft_without_a_start_list(db):
    _create_race(db)

    data = season_standings(db, SEASON_ID, today=date(2099, 2, 1))

    assert data["races_without_results"] == []


def test_timekeeper_standings_leave_out_a_raced_draft_but_report_it(db):
    """PDF pořadí se zveřejňuje - výsledky konceptu v něm nesmí být, ale obsluha to musí vědět."""
    race = _create_race(db)
    _create_start_list_entry(db, race, time1=40.0, time_sum=40.0)

    data = season_standings(db, SEASON_ID, today=date(2099, 2, 1))

    assert data["races"] == []
    assert [r["id"] for r in data["races_without_results"]] == [race.id]


@pytest.mark.parametrize("race_date", [date(2099, 3, 1), None])
def test_timekeeper_standings_report_a_raced_draft_whatever_its_date(db, race_date):
    race = _create_race(db, datum=race_date)
    _create_start_list_entry(db, race, time1=40.0, time_sum=40.0)

    data = season_standings(db, SEASON_ID, today=date(2099, 2, 1))

    assert [(r["id"], r["published"]) for r in data["races_without_results"]] == [(race.id, False)]


def test_timekeeper_standings_do_not_report_a_draft_without_times(db):
    race = _create_race(db)
    _create_start_list_entry(db, race)

    data = season_standings(db, SEASON_ID, today=date(2099, 2, 1))

    assert data["races_without_results"] == []


@pytest.mark.parametrize("published", [True, False])
def test_season_is_finished_only_by_a_published_final(db, published):
    race = _create_race(db, published=published, is_final=True)
    _create_start_list_entry(db, race, time1=40.0, time_sum=40.0)

    assert season_finished(db, SEASON_ID) is published


# --- administrace ----------------------------------------------------------


def test_admin_sees_the_draft(client, db, admin_headers):
    race = _create_race(db)

    races = client.get("/api/admin/races", headers=admin_headers).json()
    detail = client.get(f"/api/admin/races/{race.id}", headers=admin_headers).json()

    assert [r["published"] for r in races] == [False]
    assert detail["published"] is False


@pytest.mark.parametrize(
    ("sent", "stored"), [({}, True), ({"published": False}, False), ({"published": True}, True)]
)
def test_new_race_is_published_unless_created_as_a_draft(client, db, admin_headers, sent, stored):
    payload = {"datum": "2099-01-31", "race_nr": "JMLP2098-01", "season_id": SEASON_ID, **sent}

    response = client.post("/api/admin/races", json=payload, headers=admin_headers)

    assert response.status_code == 200
    assert response.json()["published"] is stored


def test_publishing_a_draft_puts_it_on_the_web(client, db, admin_headers):
    race = _create_race(db)

    response = client.put(
        f"/api/admin/races/{race.id}", json={"published": True}, headers=admin_headers
    )

    assert response.status_code == 200
    assert client.get(f"/races/{race.id}").status_code == 200


@pytest.mark.parametrize("sent", [{"registration": False}, {"published": None}])
def test_update_without_a_publication_state_keeps_it(client, db, admin_headers, sent):
    race = _create_race(db)

    response = client.put(f"/api/admin/races/{race.id}", json=sent, headers=admin_headers)

    assert response.status_code == 200
    assert response.json()["published"] is False


def test_withdrawing_a_race_ends_its_live_broadcast(client, db, admin_headers):
    """Opětovné publikování nesmí samo obnovit přenos, který nikdo nespustil."""
    race = _create_race(db, published=True, is_live=True)

    client.put(f"/api/admin/races/{race.id}", json={"published": False}, headers=admin_headers)
    client.put(f"/api/admin/races/{race.id}", json={"published": True}, headers=admin_headers)

    assert client.get("/races/live/status").status_code == 404


@pytest.mark.parametrize("fields", [{}, {"excluded": True}, {"time1": 40.0, "time_sum": 40.0}])
def test_race_with_a_start_list_cannot_become_a_draft(client, db, admin_headers, fields):
    race = _create_race(db, published=True, is_live=True)
    _create_start_list_entry(db, race, **fields)

    response = client.put(
        f"/api/admin/races/{race.id}",
        json={"published": False, "registration": False, "areal_name": "Nový areál"},
        headers=admin_headers,
    )

    assert response.status_code == 409
    assert "do konceptu ho vrátit nejde" in response.json()["detail"]
    db.refresh(race)
    assert (race.published, race.is_live, race.registration) == (True, True, True)
    assert db.query(models.Areal).count() == 0


def test_race_with_a_results_document_cannot_become_a_draft(client, db, admin_headers, tmp_path):
    race = _create_race(db, published=True)
    _attach_document(db, race, "vysledky", tmp_path / "vysledky.pdf")

    response = client.put(
        f"/api/admin/races/{race.id}", json={"published": False}, headers=admin_headers
    )

    assert response.status_code == 409
    assert client.get(f"/races/{race.id}").status_code == 200


def test_race_with_only_a_race_notice_can_become_a_draft(client, db, admin_headers, tmp_path):
    race = _create_race(db, published=True)
    _attach_document(db, race, "propozice", tmp_path / "propozice.pdf")

    response = client.put(
        f"/api/admin/races/{race.id}", json={"published": False}, headers=admin_headers
    )

    assert response.status_code == 200


@pytest.mark.parametrize("sent", [{"published": True}, {"registration": False}])
def test_race_with_a_start_list_can_still_be_edited(client, db, admin_headers, sent):
    race = _create_race(db, published=True)
    _create_start_list_entry(db, race)

    response = client.put(f"/api/admin/races/{race.id}", json=sent, headers=admin_headers)

    assert response.status_code == 200


def test_draft_that_got_a_start_list_can_be_saved_and_published(client, db, admin_headers):
    """Startovku mohl vytvořit notebook, který měl koncept vybraný."""
    race = _create_race(db)
    _create_start_list_entry(db, race)
    url = f"/api/admin/races/{race.id}"

    saved = client.put(url, json={"published": False}, headers=admin_headers)
    published = client.put(url, json={"published": True}, headers=admin_headers)

    assert (saved.status_code, published.status_code) == (200, 200)
    assert published.json()["published"] is True


@pytest.mark.parametrize("started", [True, False])
def test_admin_list_and_detail_say_whether_the_race_has_a_start_list(
    client, db, admin_headers, started
):
    race = _create_race(db)
    if started:
        _create_start_list_entry(db, race)

    listed = client.get("/api/admin/races", headers=admin_headers).json()[0]
    detail = client.get(f"/api/admin/races/{race.id}", headers=admin_headers).json()

    assert (listed["has_start_list"], detail["has_start_list"]) == (started, started)


def test_publication_state_cannot_be_changed_by_the_timekeeper(client, db, timekeeper_headers):
    race = _create_race(db)

    response = client.put(
        f"/api/admin/races/{race.id}", json={"published": True}, headers=timekeeper_headers
    )

    assert response.status_code == 403


def test_publication_state_cannot_be_changed_without_login(client, db):
    race = _create_race(db)

    assert client.put(f"/api/admin/races/{race.id}", json={"published": True}).status_code == 403


def test_invalid_publication_state_is_rejected(client, db, admin_headers):
    race = _create_race(db)

    response = client.put(
        f"/api/admin/races/{race.id}", json={"published": "možná"}, headers=admin_headers
    )

    assert response.status_code == 422


@pytest.mark.parametrize("published", [True, False])
def test_admin_dashboard_shows_only_published_races_as_upcoming(
    client, db, admin_headers, published
):
    _create_race(db, published=published)

    stats = client.get("/api/admin/dashboard/stats", headers=admin_headers).json()

    assert (stats["upcoming_race"] is not None) is published
    assert stats["counts"]["open_registrations"] == (1 if published else 0)


# --- migrace ---------------------------------------------------------------


def test_migration_keeps_existing_races_published_and_can_run_again(db):
    race = _create_race(db, published=True)
    db.close()

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE fuj_jmlp_race DROP COLUMN published"))
    try:
        with engine.begin() as conn:
            _m_race_published(conn)
            _m_race_published(conn)
    finally:
        # Schéma je společné pro celý běh - bez sloupce by spadly i ostatní testy.
        with engine.begin() as conn:
            if not _column_exists(conn, "fuj_jmlp_race", "published"):
                conn.execute(text(_RESTORE_COLUMN))

    with engine.begin() as conn:
        assert (
            conn.execute(
                text("SELECT published FROM fuj_jmlp_race WHERE id = :id"), {"id": race.id}
            ).scalar()
            == 1
        )
