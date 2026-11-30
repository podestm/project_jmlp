"""Import přihlášek závodu z CSV ve tvaru, v jakém je vydává export přihlášek.

Slouží k převzetí přihlášených z jednoho závodu do druhého. Export neobsahuje id
závodníka, takže se závodník dohledává v registru. Koho v něm import nenajde
jednoznačně, toho jen nahlásí: zakládat ho by z překlepu v souboru udělalo
duplicitního závodníka.
"""

import codecs
import csv
import io
import logging
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import bindparam, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models
from ..utils import convert_utf8_field, csv_safe, fix_encoding, get_category_for_birth_year

logger = logging.getLogger(__name__)

# Sloupce exportu přihlášek (routers/admin/registrations.py) - import čte přesně je.
CSV_COLUMNS = ("jmeno", "prijmeni", "sex", "rocnik_narozeni", "oddil", "body_jmlp", "id_slcr")
CSV_DELIMITER = ";"
MAX_FILE_BYTES = 1024 * 1024
MAX_ROWS = 2000

_SEX_CODES = {"M": 1, "Z": 2}


@dataclass(frozen=True)
class CsvRow:
    line: int
    name: str
    surname: str
    sex: str
    year: str

    @property
    def label(self) -> str:
        return " ".join(part for part in (self.surname, self.name, self.year) if part)


@dataclass
class ImportReport:
    """Výsledek importu; `rejected` nese k řádku i důvod, proč se nepřevzal."""

    registered: list[CsvRow] = field(default_factory=list)
    already_registered: list[CsvRow] = field(default_factory=list)
    rejected: list[tuple[CsvRow, str]] = field(default_factory=list)


def parse_registrations_csv(content: bytes) -> list[CsvRow]:
    """Řádky souboru; ValueError s českou zprávou, když to není export přihlášek."""
    if len(content) > MAX_FILE_BYTES:
        raise ValueError("Soubor je příliš velký (nejvýš 1 MB).")

    lines = csv.reader(
        io.StringIO(_decode(content), newline=""), delimiter=CSV_DELIMITER, strict=True
    )
    try:
        header = [cell.strip() for cell in next(lines, [])]
        if tuple(header) != CSV_COLUMNS:
            raise ValueError(
                "Soubor není export přihlášek. Čekají se sloupce "
                f"{CSV_DELIMITER.join(CSV_COLUMNS)}."
            )
        rows = [
            _parse_row(lines.line_num, cells)
            for cells in lines
            if any(cell.strip() for cell in cells)
        ]
    except csv.Error as error:
        raise ValueError("Soubor se nepodařilo přečíst jako CSV.") from error

    if not rows:
        raise ValueError("V souboru nejsou žádní závodníci.")
    if len(rows) > MAX_ROWS:
        raise ValueError(f"V souboru je příliš mnoho řádků (nejvýš {MAX_ROWS}).")
    return rows


def import_registrations(
    db: Session, race_id: int, rows: list[CsvRow], *, dry_run: bool
) -> ImportReport:
    """Přihlásí závodníky ze souboru k závodu; `dry_run` jen spočítá, co by se stalo.

    Opakovaný import je neškodný: kdo už přihlášený je, se přeskočí. Údaje
    závodníka v registru se nemění.
    """
    racers = _find_racers(db, rows)
    taken = {
        racer_id
        for (racer_id,) in db.execute(
            text("SELECT racer_id FROM fuj_jmlp_race_registration WHERE race_id = :race_id"),
            {"race_id": race_id},
        )
    }

    report = ImportReport()
    category_ids: dict[tuple[int, int], int | None] = {}
    for row in rows:
        try:
            racer = _match_racer(row, racers)
        except ValueError as error:
            report.rejected.append((row, str(error)))
            continue
        if racer.id in taken:
            report.already_registered.append(row)
            continue

        taken.add(racer.id)
        if dry_run:
            report.registered.append(row)
            continue

        group = (racer.year, racer.sex)
        if group not in category_ids:
            category_ids[group] = get_category_for_birth_year(*group, db)
        if _register(db, race_id, racer.id, category_ids[group]):
            report.registered.append(row)
        else:
            report.already_registered.append(row)
    return report


def _decode(content: bytes) -> str:
    # Export je v cp1250, Excel ho ale umí uložit i jako UTF-8. Některé dvojice velkých
    # písmen (ÍŽ, ÚŠ) jsou v cp1250 náhodou i platné UTF-8, jen z nich vyjdou znaky,
    # které cp1250 nezná - podle toho se pozná, že soubor v UTF-8 není.
    try:
        decoded = content.decode("utf-8-sig")
        if not content.startswith(codecs.BOM_UTF8):
            decoded.encode("cp1250")
        return decoded
    except UnicodeError:
        pass
    try:
        return content.decode("cp1250")
    except UnicodeDecodeError as error:
        raise ValueError("Soubor má neznámé kódování. Uložte ho jako CSV z Excelu.") from error


def _parse_row(line: int, cells: list[str]) -> CsvRow:
    if len(cells) != len(CSV_COLUMNS):
        raise ValueError(f"Řádek {line} má jiný počet sloupců než hlavička.")
    values = dict(zip(CSV_COLUMNS, (_unescape(cell.strip()) for cell in cells), strict=True))
    return CsvRow(
        line=line,
        name=values["jmeno"],
        surname=values["prijmeni"],
        sex=values["sex"],
        year=values["rocnik_narozeni"],
    )


def _unescape(value: str) -> str:
    """Vrátí hodnotu před ochranou proti vzorcům, kterou přidává csv_safe."""
    if value.startswith("'") and csv_safe(value[1:]) == value:
        return value[1:]
    return value


def _normalized(value: str | None) -> str:
    return " ".join((fix_encoding(value) if value else "").split()).casefold()


def _identity(name: str | None, surname: str | None, year: int) -> tuple[str, str, int]:
    return _normalized(name), _normalized(surname), year


def _find_racers(db: Session, rows: Iterable[CsvRow]) -> dict[tuple, list]:
    """Závodníci ročníků ze souboru podle identity (jméno, příjmení, ročník)."""
    years = {int(row.year) for row in rows if _is_year(row.year)}
    racers: dict[tuple, list] = defaultdict(list)
    if not years:
        return racers

    query = text(f"""
        SELECT r.id, r.year, r.sex,
               {convert_utf8_field('r.name')} AS name,
               {convert_utf8_field('r.surname')} AS surname
        FROM fuj_jmlp_racer r
        WHERE r.year IN :years
    """).bindparams(bindparam("years", expanding=True))
    for racer in db.execute(query, {"years": sorted(years)}):
        racers[_identity(racer.name, racer.surname, racer.year)].append(racer)
    return racers


def _is_year(value: str) -> bool:
    return len(value) == 4 and value.isascii() and value.isdigit()


def _match_racer(row: CsvRow, racers: dict[tuple, list]):
    """Jediný závodník odpovídající řádku; ValueError s důvodem, když není jednoznačný."""
    if not row.name or not row.surname:
        raise ValueError("Chybí jméno nebo příjmení.")
    if not _is_year(row.year):
        raise ValueError("Vyplňte ročník narození ve tvaru 2015.")
    if row.sex not in _SEX_CODES:
        raise ValueError("Pohlaví musí být M nebo Z.")

    candidates = [
        racer
        for racer in racers.get(_identity(row.name, row.surname, int(row.year)), [])
        if racer.sex == _SEX_CODES[row.sex]
    ]
    if not candidates:
        raise ValueError("Závodník není v registru.")

    # Databáze stejnou identitu dvakrát nepustí; shodné jsou jen záznamy, z nichž jeden
    # má jméno ve starém dvojitém kódování. Který z nich je ten pravý, se nehádá.
    if len(candidates) > 1:
        raise ValueError("V registru je víc takových závodníků.")
    return candidates[0]


def _register(db: Session, race_id: int, racer_id: int, category_id: int | None) -> bool:
    """Založí přihlášku; False, když ji mezitím založil někdo jiný."""
    db.add(models.Registration(race_id=race_id, racer_id=racer_id, category_id=category_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        logger.warning("Import: přihláška už existuje race_id=%s racer_id=%s", race_id, racer_id)
        return False
    return True
