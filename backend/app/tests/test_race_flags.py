"""Příznaky závodu (registrace, uzavření) ve výpisu časomíry a na přehledu administrace.

Sloupce jsou BIT(1). Surový dotaz z nich vrací bytes a neprázdné bytes jsou
v Pythonu vždy True, takže časomíra hlásila „Registrace otevřena“ u každého závodu.
"""

from datetime import date

import pytest

from app import models

# Pevné datum daleko v budoucnu: přehled ukazuje jen závod, který teprve bude.
RACE_DATE = date(2099, 1, 31)


def _create_race(db, *, registration: bool, closed: bool = False) -> models.Race:
    race = models.Race(
        race_nr="JMLP2098-01",
        datum=RACE_DATE,
        season_id=2098,
        closed=closed,
        registration=registration,
        race_method_id=1,
    )
    db.add(race)
    db.commit()
    db.refresh(race)
    return race


@pytest.mark.parametrize("is_open", [True, False])
def test_timekeeper_race_list_reports_the_stored_registration_state(
    client, db, timekeeper_headers, is_open
):
    _create_race(db, registration=is_open)

    response = client.get("/api/timekeeper/races", headers=timekeeper_headers)

    assert response.status_code == 200
    assert response.json()[0]["registration"] is is_open


@pytest.mark.parametrize("is_closed", [True, False])
def test_timekeeper_race_list_reports_the_stored_closed_state(
    client, db, timekeeper_headers, is_closed
):
    _create_race(db, registration=False, closed=is_closed)

    response = client.get("/api/timekeeper/races", headers=timekeeper_headers)

    assert response.status_code == 200
    assert response.json()[0]["closed"] is is_closed


@pytest.mark.parametrize("is_open", [True, False])
def test_admin_dashboard_reports_the_registration_state_of_the_upcoming_race(
    client, db, admin_headers, is_open
):
    _create_race(db, registration=is_open)

    response = client.get("/api/admin/dashboard/stats", headers=admin_headers)

    assert response.status_code == 200
    assert response.json()["upcoming_race"]["registration"] is is_open
