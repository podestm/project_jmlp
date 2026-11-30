"""Import přihlášek z CSV - POST /api/admin/races/{id}/registrations/import.

Soubor má tvar exportu přihlášek, takže se přihlášení dají převzít z jednoho
závodu do druhého. Export nenese id závodníka: testy proto hlídají hlavně to,
že se nepřihlásí nikdo jiný, než kdo v souboru je.
"""

from datetime import date, datetime

import pytest

from app import models

HEADER = "jmeno;prijmeni;sex;rocnik_narozeni;oddil;body_jmlp;id_slcr"


def _save(db, instance):
    db.add(instance)
    db.commit()
    db.refresh(instance)
    return instance


def _race(db, race_nr="JMLP2098-02", **fields):
    values = {
        "datum": date(2099, 2, 14),
        "season_id": 2098,
        "closed": False,
        "registration": True,
        "race_method_id": 1,
    }
    return _save(db, models.Race(race_nr=race_nr, **{**values, **fields}))


def _racer(db, name="Žofie", surname="Příkladná", year=2015, sex=2, **fields):
    return _save(db, models.Racer(name=name, surname=surname, year=year, sex=sex, **fields))


def _club(db, name):
    return _save(db, models.Club(name=name, valid=True))


def _register(db, race, racer):
    _save(
        db,
        models.Registration(race_id=race.id, racer_id=racer.id, registered_at=datetime(2098, 9, 1)),
    )


def _csv(*rows: str, encoding="cp1250") -> bytes:
    return "\r\n".join([HEADER, *rows, ""]).encode(encoding)


def _post(client, headers, race_id, content, *, dry_run=False):
    return client.post(
        f"/api/admin/races/{race_id}/registrations/import",
        params={"dry_run": dry_run},
        files={"file": ("registrace.csv", content, "text/csv")},
        headers=headers,
    )


def _registered_ids(db, race) -> list[int]:
    db.expire_all()
    rows = db.query(models.Registration).filter(models.Registration.race_id == race.id)
    return sorted(row.racer_id for row in rows)


ROW = "Žofie;Příkladná;Z;2015;;;"


def test_export_of_one_race_imports_into_another(client, db, admin_headers):
    source, target = _race(db, "JMLP2098-01"), _race(db)
    club = _club(db, "Klub Ěščřž; s.r.o.")
    racers = [
        _racer(db, club_id=club.id, slcr_id="AB12"),
        _racer(db, name="Jan", surname="O'Zkouška", sex=1),
    ]
    for racer in racers:
        _register(db, source, racer)
    exported = client.get(f"/api/admin/races/{source.id}/export-csv", headers=admin_headers)

    response = _post(client, admin_headers, target.id, exported.content)

    assert response.status_code == 200, response.text
    assert len(response.json()["registered"]) == 2
    assert _registered_ids(db, target) == sorted(racer.id for racer in racers)
    assert len(_registered_ids(db, source)) == 2


def test_formula_protection_of_the_export_does_not_break_the_match(client, db, admin_headers):
    source, target = _race(db, "JMLP2098-01"), _race(db)
    racer = _racer(db, name="-Jan", sex=1)
    _register(db, source, racer)
    exported = client.get(f"/api/admin/races/{source.id}/export-csv", headers=admin_headers)

    _post(client, admin_headers, target.id, exported.content)

    assert _registered_ids(db, target) == [racer.id]


@pytest.mark.parametrize("name", ["Žofie", "Jiří", "Čeněk"])
def test_legacy_double_encoded_name_survives_the_round_trip(client, db, admin_headers, name):
    source, target = _race(db, "JMLP2098-01"), _race(db)
    racer = _racer(db, name=name.encode().decode("latin1"))
    _register(db, source, racer)

    exported = client.get(f"/api/admin/races/{source.id}/export-csv", headers=admin_headers)
    _post(client, admin_headers, target.id, exported.content)

    assert exported.status_code == 200
    assert name in exported.content.decode("cp1250")
    assert _registered_ids(db, target) == [racer.id]


def test_name_outside_the_export_encoding_is_reported_not_lost(client, db, admin_headers):
    source, target = _race(db, "JMLP2098-01"), _race(db)
    racers = [_racer(db, name="Nuño", sex=1), _racer(db)]
    for racer in racers:
        _register(db, source, racer)

    exported = client.get(f"/api/admin/races/{source.id}/export-csv", headers=admin_headers)
    body = _post(client, admin_headers, target.id, exported.content).json()

    assert len(body["rejected"]) == 1
    assert _registered_ids(db, target) == [racers[1].id]


@pytest.mark.parametrize("surname", ["CÍŽEK", "HÚŠA"])
def test_export_that_is_also_valid_utf8_is_read_as_the_export(client, db, admin_headers, surname):
    race = _race(db)
    racer = _racer(db, name="Jan", surname=surname, sex=1)

    _post(client, admin_headers, race.id, _csv(f"Jan;{surname};M;2015;;;"))

    assert _registered_ids(db, race) == [racer.id]


def test_preview_reports_the_result_and_writes_nothing(client, db, admin_headers):
    race = _race(db)
    _racer(db)

    body = _post(client, admin_headers, race.id, _csv(ROW), dry_run=True).json()

    assert body["dry_run"] is True
    assert body["registered"] == [{"line": 2, "label": "Příkladná Žofie 2015"}]
    assert _registered_ids(db, race) == []


def test_import_is_a_preview_unless_asked_to_write(client, db, admin_headers):
    race = _race(db)
    _racer(db)

    response = client.post(
        f"/api/admin/races/{race.id}/registrations/import",
        files={"file": ("registrace.csv", _csv(ROW), "text/csv")},
        headers=admin_headers,
    )

    assert response.json()["dry_run"] is True
    assert _registered_ids(db, race) == []


def test_repeated_import_registers_nobody_twice(client, db, admin_headers):
    race = _race(db)
    racer = _racer(db)

    _post(client, admin_headers, race.id, _csv(ROW))
    body = _post(client, admin_headers, race.id, _csv(ROW)).json()

    assert body["registered"] == []
    assert len(body["already_registered"]) == 1
    assert _registered_ids(db, race) == [racer.id]


def test_racer_listed_twice_in_the_file_is_registered_once(client, db, admin_headers):
    race = _race(db)
    racer = _racer(db)

    body = _post(client, admin_headers, race.id, _csv(ROW, ROW)).json()

    assert (len(body["registered"]), len(body["already_registered"])) == (1, 1)
    assert _registered_ids(db, race) == [racer.id]


@pytest.mark.parametrize("fields", [{"published": False}, {"registration": False}])
def test_admin_can_fill_a_draft_or_a_race_with_closed_registration(
    client, db, admin_headers, fields
):
    race = _race(db, **fields)
    racer = _racer(db)

    _post(client, admin_headers, race.id, _csv(ROW))

    assert _registered_ids(db, race) == [racer.id]


@pytest.mark.parametrize("encoding", ["cp1250", "utf-8", "utf-8-sig"])
def test_file_resaved_in_another_encoding_is_read(client, db, admin_headers, encoding):
    race = _race(db)
    racer = _racer(db)

    _post(client, admin_headers, race.id, _csv(ROW, encoding=encoding))

    assert _registered_ids(db, race) == [racer.id]


def test_case_and_extra_spaces_do_not_hide_a_racer(client, db, admin_headers):
    race = _race(db)
    racer = _racer(db)

    _post(client, admin_headers, race.id, _csv(" žofie ;PŘÍKLADNÁ;Z;2015;;;"))

    assert _registered_ids(db, race) == [racer.id]


@pytest.mark.parametrize(
    ("row", "reason"),
    [
        ("Neznámá;Příkladná;Z;2015;;;", "není v registru"),
        ("Žofie;Příkladná;Z;2016;;;", "není v registru"),
        ("Žofie;Příkladná;M;2015;;;", "není v registru"),
        ("Zofie;Příkladná;Z;2015;;;", "není v registru"),
        (";Příkladná;Z;2015;;;", "jméno"),
        ("Žofie;Příkladná;Z;;;;", "ročník"),
        ("Žofie;Příkladná;Z;15;;;", "ročník"),
        ("Žofie;Příkladná;X;2015;;;", "Pohlaví"),
    ],
)
def test_row_without_a_certain_racer_is_reported_and_creates_nobody(
    client, db, admin_headers, row, reason
):
    race = _race(db)
    _racer(db)

    body = _post(client, admin_headers, race.id, _csv(row)).json()

    assert body["rejected"][0]["line"] == 2
    assert reason in body["rejected"][0]["reason"]
    assert _registered_ids(db, race) == []
    assert db.query(models.Racer).count() == 1


def test_one_bad_row_does_not_stop_the_others(client, db, admin_headers):
    race = _race(db)
    racer = _racer(db)

    body = _post(client, admin_headers, race.id, _csv("Kdo;Ví;M;2015;;;", ROW)).json()

    assert (len(body["registered"]), len(body["rejected"])) == (1, 1)
    assert _registered_ids(db, race) == [racer.id]


def test_indistinguishable_namesakes_are_reported_not_guessed(client, db, admin_headers):
    race = _race(db)
    _racer(db)
    _racer(db, name="Žofie".encode().decode("latin1"))

    body = _post(client, admin_headers, race.id, _csv(ROW)).json()

    assert "víc takových závodníků" in body["rejected"][0]["reason"]
    assert _registered_ids(db, race) == []


def test_import_sets_the_category_by_birth_year(client, db, admin_headers):
    race = _race(db)
    _racer(db)
    category = _save(
        db,
        models.Category(name="U12", min_birth_year=2014, max_birth_year=2016, sex=2, active=True),
    )

    _post(client, admin_headers, race.id, _csv(ROW))

    db.expire_all()
    assert db.query(models.Registration).one().category_id == category.id


def test_import_does_not_change_the_racer(client, db, admin_headers):
    race = _race(db)
    racer = _racer(db, slcr_id="S1")

    _post(client, admin_headers, race.id, _csv("Žofie;Příkladná;Z;2015;Jiný klub;;S9"))

    db.refresh(racer)
    assert (racer.slcr_id, racer.club_id) == ("S1", None)


@pytest.mark.parametrize(
    "content",
    [
        b"",
        b"jmeno;prijmeni\r\nA;B\r\n",
        HEADER.replace(";", ",").encode() + b"\r\n",
        _csv(),
        _csv("Žofie;Příkladná;Z;2015"),
        _csv('Žofie;Příkladná;Z;2015;;;"x', ROW),
        b"\x81\x00\xff\xfe" * 4,
        b"x" * (1024 * 1024 + 1),
        _csv(*["A;B;M;2015;;;"] * 2001),
    ],
    ids=["empty", "header", "delimiter", "no-rows", "columns", "quote", "binary", "size", "rows"],
)
def test_file_that_is_not_the_export_is_rejected_with_a_message(client, db, admin_headers, content):
    race = _race(db)

    response = _post(client, admin_headers, race.id, content)

    assert response.status_code == 400
    assert response.json()["detail"]


def test_import_without_a_file_is_rejected(client, db, admin_headers):
    race = _race(db)

    response = client.post(
        f"/api/admin/races/{race.id}/registrations/import", headers=admin_headers
    )

    assert response.status_code == 422


def test_import_into_a_missing_race_is_not_found(client, db, admin_headers):
    assert _post(client, admin_headers, 9999, _csv(ROW)).status_code == 404


def test_timekeeper_cannot_import_registrations(client, db, timekeeper_headers):
    race = _race(db)
    _racer(db)

    assert _post(client, timekeeper_headers, race.id, _csv(ROW)).status_code == 403
    assert _registered_ids(db, race) == []


def test_import_requires_login(client, db):
    race = _race(db)

    assert _post(client, {}, race.id, _csv(ROW)).status_code == 403
