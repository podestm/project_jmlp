# backend/AGENTS.md

FastAPI app in `app/`. Read the root [AGENTS.md](../AGENTS.md) first; this file adds backend rules.

## Layout

- `app/main.py` — app init, router registration, runs migrations on startup.
- `app/routers/` — public endpoints at the top level (`races.py`, `registration.py`, `posts.py`, …);
  `admin/` (every sub-router depends on `require_role("admin")`, see `admin/__init__.py`);
  `timekeeper/` (accepts roles `admin` and `timekeeper`; mutations are idempotent, see `idempotency.py`).
- `app/services/` — domain logic shared by routers (seasons, standings, start list, naming, files, SLČR/FIS export).
  Put new logic here, not in routers.
- `app/models.py` — SQLAlchemy models (mostly for typing and a few ORM uses), `app/schemas.py` — Pydantic models.
- `app/migrations.py` — idempotent startup migrations. `app/utils.py` — season helpers, `fix_encoding()`.
- `app/tests/` — pytest against real MySQL; `schema.sql` is the production schema without data.

## Rules

- **Raw SQL with bound parameters.** Routers use `db.execute(text("… WHERE id = :id"), {"id": …})`.
  Never build SQL with f-strings or `%` from request data. Identifiers that must be dynamic come from a
  fixed allow-list in code.
- **MyISAM: no foreign keys, no transactions.** Do not add `ForeignKey(...)`; multi-row invariants are kept
  by single statements (e.g. `UPDATE … SET is_current = (id = :id)`) or by ordering writes so a partial
  failure is harmless.
- **Booleans** in models use `BitBoolean` (MySQL `BIT(1)`), never `Boolean`.
  Raw SQL must read a `BIT(1)` column as `col+0`: without it PyMySQL returns bytes and `bool(b"\x00")` is
  true, so every race looked open in the timekeeper. New flags are `TINYINT(1)`.
- **Legacy text**: old rows may be double-encoded UTF-8; read them through `fix_encoding()`. New text
  columns are explicitly `utf8mb4` and are read without it.
- **Seasons**: a season runs 1 Aug – 31 Jul and its id is the **starting** year. "The current season" is
  `services/seasons.current_season_id(db)` (flagged season, date fallback). `get_current_season_id(date)`
  is only for converting a date.
- **Schema changes** (ask first): add an idempotent `_m_<name>(conn)` to `migrations.py` that checks
  `INFORMATION_SCHEMA` before acting, append it to the migration list, and update `app/tests/schema.sql`
  so the tests see the same schema. Migrations run in every worker under a MySQL named lock.
- **Auth**: one JWT for admin and timekeeper. Every new
  admin route lives under `routers/admin/` so it inherits the role check; public routes must filter
  unpublished records (posts, attachments): a draft must not be reachable by id. Add a test for it.
- **Draft races** (`fuj_jmlp_race.published = 0`) exist only in the admin: every public query over races
  filters `published = 1` (tests: `test_race_published.py`). The timekeeper list and by-id
  endpoints never filter: the race picker hides drafts (`visibleRaces`), because only the notebook knows
  whether it holds a selection or unsent times for one. Rolling back past this column exposes every draft.
  A published race with a start list or a results document cannot become a draft (409, `race_publication.py`).
- **Registration import** (`services/registration_import.py`) reads exactly the columns the export writes
  (shared `CSV_COLUMNS`). It never creates or edits a racer: an unmatched row is reported, because a typo
  would become a duplicate child in the registry. Without `dry_run=false` it writes nothing.
- **Bulk e-mail** (`services/bulk_mail.py`, `mailer.py`): contacts get one message with the addresses only in the
  envelope (they never see each other). The text must have been sent as a test first, and the same text never
  goes to one address twice: who already has it is skipped. A lost connection leaves the row `pending`, which
  counts as received because the mail may have left. Never log addresses or SMTP exception texts (they contain
  them). `MAIL_DRY_RUN` on the test instance must stay: its database holds real contacts.
- **Contacts** of kind `other` are mail-only and must never reach the public `/contacts`.
- **Timekeeper mutations** accept `X-Idempotency-Key` and must return the stored response on replay;
  start-list writes carry `base_revision` and answer 409 on a stale revision. Never drop either.

## Tests

- Run: `harness/lib/backend-tests.sh` (all) or with pytest args, e.g. `-k start_list -x`.
- The fixture refuses to run unless the database name starts with `jmlpcz_test` — do not change that guard.
- Test names are English sentences, docstrings Czech (`.claude/rules/tests.md`); existing Czech test names
  stay until the test changes for another reason.
- New endpoint → at least: happy path, auth (401/403), validation (422), and the not-found case.
  Use the `client`, `db`, `admin_headers` and `timekeeper_headers` fixtures from `conftest.py`.
