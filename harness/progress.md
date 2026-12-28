# Progress log

Handoff notes between agent sessions and context windows. Newest entry first. A new session reads the
top entry before doing anything else; a session that ends (or is about to be compacted) adds one.
Keep entries short: what changed, what was verified, what is next, what is blocked. Facts that stay true
belong in AGENTS.md, docs/ or an ADR, not here.

Template:

```
## YYYY-MM-DD — <topic> (<feature ids>)
- Done:
- Verified: <command> → <result>
- Next:
- Blocked / decisions needed:
```

---

## 2026-12-28 — Čenkovice notice links to the race in the SLČR register
- Done: the notice of race 137 links straight to the race page in the SLČR register instead of its home page; the
  address is `slcrUrl` in `RaceDetail/registrationNotices.js`.
- Verified: frontend tests, ESLint, style rules, build, link clicked in a browser with a mock API; Ruff and backend
  tests need Docker (absent), see CI. No reviewer agents (worker session).
- Next: PR into `dev`, merged only on the coordinator's word.
- Blocked / decisions needed: none.

## 2026-12-21 — order in the season by date, no race code in public
- Done: public race endpoints send `season_order` (date among published races of the season, tie by
  `race_nr`; `services/seasons.SEASON_ORDER_COLUMN`); race page, calendar, results and live show it, live no
  longer shows the code. Admin still derives its badge from `race_nr`.
- Verified: frontend tests, ESLint, style rules, build; Ruff and backend tests need Docker (absent), see CI.
- Next: PR into `dev`, merged only on the coordinator's word after an independent check.
- Blocked / decisions needed: none.

## 2026-12-21 — registration change notice on a race page
- Done: a race listed in `RaceDetail/registrationNotices.js` shows a notice instead of the closed-registration
  panel (first: Čenkovice, id 137). After `closesAt` it no longer invites to register. Text from the owner, except the SLČR address without `www.` (the `www.`
  host does not resolve).
- Verified: frontend tests, ESLint, style rules, build, rendered with a mock API; Ruff and backend tests
  need Docker (absent), so see CI. No reviewer agents (worker session).
- Next: owner reviews the PR into `dev`; after that the usual `dev` → `main` release.
- Blocked / decisions needed: none.

## 2026-12-21 — SLČR dialog: one publish button, dense preview
- Done: owner asked to drop the confusing second button („Odeslat výsledky“, upload without publishing;
  its endpoint stays, unused by the UI) with its tests, the „Kodex“ column (it showed our category id) and
  to make the preview dense for mouse users. „Založit závody“ filled 11 codexes live with results unchanged.
- Verified: `verify.sh fast` (frontend only); the dense layout was not seen rendered.
- Next: check the table after deploy; first creation of brand new races on an empty event.
- Blocked / decisions needed: none.

## 2026-12-21 — SLČR: choosing evidence races by hand and publishing all categories
- Done: the preview lets each category pick an existing evidence race (kept in the browser per event, sent
  with every request, no DB change); same-named races ask to choose instead of creating another; „Odeslat a
  zveřejnit vše“ publishes ready categories one by one and stops at the first error; the dialog sends nothing
  while the sync queue is not empty.
- Verified: frontend tests, ESLint, style rules, Ruff and the pure matching tests locally; endpoint tests
  need Docker, so see CI on `dev`. Not tried against the live evidence.
- Next: commit and PR after consent. A choice made on one device is not known on another one.
- Blocked / decisions needed: none.

## 2026-12-21 — SLČR: creating races and filling codexes
- Done: the race mutations use the live input types (bulk has no documents, type is required, default
  „Veřejný závod“); one category's codex is filled by a single-race update and read back; a foreign codex is
  never rewritten; „hoši“ matches „chlapci“; sending all results uses the evidence codexes. The one-category
  correction worked live on 2026-12-21.
- Verified: Ruff only, input fields by live schema validation without writing; see CI on `dev` for tests.
- Next: PR to `main` after green CI and consent; first „Založit závody“ on a new empty event, then check that
  documents survived. Uploads from the app end up with the racer code in the FIS code field, cause unknown.
- Blocked / decisions needed: none.

## 2026-12-21 — SLČR: publish one category into a hand-made race
- Done: the per-category publish finds the evidence race by codex, else by a unique name; it keeps a foreign
  codex in the XML, fills a missing one for that race only and refuses a codex shared by several races.
- Verified: Ruff only. Backend tests not run locally (no Docker, `verify.sh` fails on this Mac); see CI on `dev`.
- Next: PR to `main` after green CI and the owner's consent, then a trial on one single-racer category.
  Not known yet whether evidence assigns an import by a foreign codex: change a time by 1 s and compare.
- Blocked / decisions needed: none.

## 2026-12-19 — Refused offline row edits (TK-03)
- Done: when the server refuses an offline row edit, the start list returns to the server values at once, on open
  screens and after a reload; the edit stays in the Sync Center. The last server values are kept in `confirmed_row`
  (`settleRowEdit`). A later time of the same racer no longer closes a refused edit there. An accepted edit takes over the server row, so the category follows a changed birth year.
- Verified: frontend suite, eslint, style rules, build on a Mac; `harness/verify.sh` cannot run there. The previous
  offline fixes run in production since 2026-12-19 (PR #34).
- Next: manual run on the test instance with the network off, not done yet for any of the TK-03 fixes.
- Blocked / decisions needed: none.

## 2026-12-19 — Remaining offline bugs of the start list (TK-03)
- Done: a racer shown twice and timed on both rows no longer loses a time silently, the temporary row's time is
  parked as a conflict (`parkCompetingTimes`); a replayed addition first loads the current server row; an offline
  row edit (names, start number, bib) survives a reload (`rowEdits.js`); an open edit stays open when the racer gets
  a server id and takes over the numbers the server assigned.
- Verified: frontend suite, eslint, style rules, build on a Mac; `harness/verify.sh` cannot run there, backend suite
  in CI only. Offline audit findings fixed. Not tried in a real browser with the network off.
- Next: owner tries it on the test instance. The refused row edit was fixed the same day, see above.
- Blocked / decisions needed: none.

## 2026-12-18 — Offline removal of a racer (TK-03)
- Done (sync protocol change approved by the owner): an offline removal hides the racer at once and
  after a reload; the queued DELETE keeps order with the racer's addition, times and exclusion; nothing with a
  temporary id is sent while its addition is in flight or parked; a 404 on DELETE counts as done; an addition the
  server rejected is dropped together with its removal. Dropping an addition no longer drops other racers' times
  from the same batch. A racer added again is never deleted by the removal of the first addition, even when its reply
  was lost (`sent_at` on queue items, replayed replies). "Uložit vše" splits off offline racers. Backend: removing a
  row no longer changes the revision of rows whose start number did not change.
- Verified: failure-path tests (`offline/entryRemoval.test.js`), five offline audits, frontend suite, eslint, style
  rules, build on a Mac; `harness/verify.sh` cannot run there, backend suite in CI only. Not tried in a real browser with DevTools offline.
- Next: owner tries it on the test instance. Open points were fixed on 2026-12-19, see above.
- Blocked / decisions needed: none.

## 2026-12-18 — Compact start list for laptops (TK-01)
- Done: owner-approved design (variant A): title, search, category filter, menus Listina and Tisk on one line;
  28 px rows on laptops (`pointer: fine`, ≥ 1280 px), touch devices keep 44 px targets. Odebrat moved into the
  inline edit row, the flag legend became tooltips. New kit component `Menu`. Saving and offline code unchanged.
  Added the missing `verified` record of ADM-06; without it the harness CI job failed and blocked the test deploy.
- Verified: frontend suite, eslint, prettier, style rules and build on a Mac without Docker; the backend suite
  ran only in CI. Screen checked in a browser with invented data at 1512×858 (18 racers visible), 1280, 1024, 744 and 600 px.
  code-reviewer, offline-auditor and design-reviewer findings fixed.
- Found by the offline audit, older than this change, not fixed: an offline single-row delete stays on screen
  (`localEdits.js` has no DELETE branch), a queued DELETE is neither ordered after the create of the same temp id nor
  idempotent (`entryTargets.js`), an offline row edit is missing from the local snapshot after a reload, and an edit of
  an offline-added racer closes when its id is remapped. The first two touch the sync protocol: ask the owner.
- `harness/verify.sh` does not run on macOS (bash 3.2 has no `mapfile`); its frontend steps were run by hand.
- Next: owner tries it on the test instance, then PR dev → main.
- Blocked / decisions needed: none.

## 2026-12-14 — Bulk e-mail to contacts (ADM-06, step 3)
- Done: /admin/mails: compose, mandatory test send of the same text, confirm, history.
  Recipients: single contacts, built-in and custom groups (`fuj_jmlp_contact_group`), mail-only contacts (kind
  `other`, never public) and one-off addresses. Who already has the same text is skipped.
  Replies go to an address set per mail (Reply-To, prefilled with the admin's e-mail).
  Table `fuj_jmlp_mail` (owner approved), services mailer.py + bulk_mail.py. The test instance only does dry runs.
  Mailbox info@jmlp.cz (Forpsi) works; SPF, DKIM and DMARC pass for a mail sent from its webmail.
- Verified: backend and frontend suites; screen checked in a browser with mocked data (desktop, 390 and 360 px).
  code-reviewer findings fixed (overlapping groups, subject folding, uncertain results).
- SMTP_* and MAIL_FROM are passed through docker-compose.server.yml (owner approved).
- On production since PR #33. The owner confirmed a real test mail from production and that info@jmlp.cz is
  forwarded to them (set at Forpsi). ADM-06 is passing.
- Next: nothing open for ADM-06.
- Blocked / decisions needed: none.

## 2026-12-13 — Owner-approved hotfixes on production (harness rules)
- Done: AGENTS.md "Hotfix on production": edits in the production checkout only with the owner's explicit
  consent in the conversation (no permission dialog, owner's choice); pause deploys, edit, copy + verify +
  push on `dev`, tag images, `build` / `up -d --no-deps` backend/frontend only, health check, clean up.
  settings.json: prod compose out of deny, narrow allow. Guard: exact form anchored after `docker compose`;
  also blocks docker global flags before compose, COMPOSE_FILE, kill/pause/run.
- Verified: harness/tests/run.sh PASS (48 block + 33 allow); code-reviewer found a bypass (allowed form
  anywhere later in the text) and option-before-`-f` holes, both fixed and covered by cases.
- Next: the procedure has not been run for real yet; the first hotfix should be watched.
- Blocked / decisions needed: none.

## 2026-12-13 — SLČR logo in the home hero (owner's request)
- Done: white old SLČR logo (`svaz_logo_white.png`, from the owner's mockup) bottom right of the hero in
  its own grid column, 198 px at 0.85 opacity (144 px tablet, 88 px under the buttons on mobile); replaces
  "2006 jezdíme od roku". frontend/AGENTS.md "No logo" rule now lists the SLČR exception.
- Verified: verify full PASS (vitest 1308, backend 944 + 1 pre-existing skip); new hero logo test fails
  without the change; checked in a browser at 1440, 800 and 375 px. Reviewers not run for this change.
- Next: a second (new) SLČR logo under it if the owner sends the file. Then the entries below.
- Blocked / decisions needed: none.

## 2026-12-13 — Account role choice; API docs off; register auth test
- Done: "Nový účet" form (was "Nový správce") requires choosing admin / timekeeper (no preselection);
  before it sent no role and the backend default made every new account a timekeeper (403 on admin
  login). Backend tests guard /api/admin/auth/register (anonymous 403, bad token 401, timekeeper 403).
  /docs, /redoc, /openapi.json turned off in FastAPI and removed from nginx.conf.
- Verified: verify full PASS (vitest 1297, backend 930 + 1 pre-existing skip); new tests failed before.
  code-reviewer + design-reviewer ran; long tile labels shortened after design review. Not tried in a browser.
- Next: optional — make `role` required in AdminUserCreate (auth rule, ask first). Otherwise ADM-06
  step 3 (entry below).
- Blocked / decisions needed: none.

## 2026-12-13 — Contacts admin (ADM-06 step 2)
- Done: /api/admin/contacts CRUD (kind official|club, e-mail shape check, new contact at the end of its
  group); admin screen Kontakty (settings group) with a table per group, dialog, delete with confirm.
  `backend/smtp.example` lists the SMTP variables for step 3 (Forpsi, info@jmlp.cz).
- Verified: verify fast PASS; backend contact tests 11/11; admin Contacts vitest 7/7.
- Next: step 3 — bulk e-mail; the SMTP variables go into the server's .env and into the production compose
  `environment:` (owner edits both; agents may not touch the prod compose). The test instance must never
  get them: it holds a copy of the real contacts.
- Blocked / decisions needed: none.

## 2026-12-13 — Contacts in the database (ADM-06 step 1); post image header
- Done: migration 019 `fuj_jmlp_contact` seeded with the former hardcoded Kontakty list; public
  `GET /contacts` (nginx + vite proxy); Kontakty page loads it with loading/error states. Earlier today:
  BibDate shows day + month only (no year, no weekday in `row`); post image "Nahoře" is honoured on the
  home page and renders as a 100 px cropped header (owner's requests). `.deploy-allow-weekend` ignored.
- Verified: verify fast PASS; backend tests for contacts (3) on throwaway MySQL; header change checked in a
  browser on the test instance before the 100 px crop (the crop itself not yet seen in a browser).
- Next: ADM-06 step 2 (admin CRUD for contacts), step 3 (bulk e-mail) needs an SMTP mailbox on jmlp.cz.
- Blocked / decisions needed: /opt/jmlp is the production checkout — work in a separate clone; twice today
  someone left local changes there that blocked the deploy.

## 2026-12-13 — BibDate without the year (owner's request)
- Done: BibDate `table`/`list` show only the month ("led", not "led 27" — read as 27 January); the year
  follows from the season. Screen readers keep the full date. `yearShort` removed (no other consumer).
- Verified: verify fast PASS (vitest related 327/327); new test fails on the old label. Not tried in a browser.
- Next: admin race create/update match areal and organizer by exact name and silently create a new one on a
  miss (`routers/admin/races.py`) — legacy-encoded names can duplicate; ids sent by the client are ignored.
  Needs its own feature. Then the `save_times` item from 2026-11-30, then HAR-04.
- Blocked / decisions needed: none.

## 2026-11-30 — Draft races, registration import, race flags (ADM-02, ADM-03)
- Done: BIT(1) race flags read with +0 (timekeeper and dashboard showed every race as open); draft races
  (`fuj_jmlp_race.published`, migration 018); CSV import of registrations in the export format; export reads
  legacy names through fix_encoding; "Co můžete udělat teď" removed from a closed race (owner's request).
- Verified: verify full in a clean clone with the locked dependencies; every draft filter checked by
  mutation. Reviewed by code-reviewer, offline-auditor and design-reviewer. Not tried in a browser.
- Next: batch times for a start-list row that no longer exists are dropped with 200 (`timing.py` `save_times`)
  — the offline queue marks them done; needs its own feature before the first race. Then HAR-04.
- Blocked / decisions needed: `PUT /races/{id}/live` is a toggle without an idempotency key (sync protocol,
  ask first). Rolling production back past migration 018 makes drafts public.

## 2026-11-07 — Formatters enforced (code-style rules)
- Done: Prettier 3.3.3 + Ruff 0.6.9 configured as in .claude/rules; one-off reformat (5438527) and Ruff safe
  fixes (9e0bbd3), both in .git-blame-ignore-revs; remaining 25 findings fixed by hand (exception chaining,
  unused variables, imports). PostToolUse hook now formats each written file (ruff format / prettier --write)
  and replaces py_compile (which left root-owned __pycache__) with ruff check. verify.sh fast/full and CI
  check formatting. harness/lib/ruff.sh: local ruff or the pinned image, writes as the backend/ owner.
- Verified: verify full after the reformat (frontend 1249, backend 810, build); backend suite after each
  lint commit; `prettier --check .`, `ruff format --check .`, `ruff check .` clean; hook tried on a backend
  and a frontend file; verify fast PASS.
- Next: HAR-04 Playwright e2e suite.
- Blocked / decisions needed: none.

## 2026-11-07 — Live timing cache (PERF-01)
- Done: GET /races/live served from a per-worker 2 s cache of the encoded JSON (services/live_cache.py);
  one caller refreshes, others get the previous payload but never older than 4 s; failures not cached.
  Payload building moved from the router to services/live.py.
- Verified: harness/load/run.sh live — 1000 viewers p95 4 ms (was failing at 600), 1600 viewers p95 144 ms;
  backend suite 810 passed; code-reviewer: approve, its major finding (unbounded stale fallback) fixed.
- Next: finish the formatter work (Ruff manual fixes, enforcement in hook/verify/CI); HAR-04.
- Blocked / decisions needed: none.

## 2026-11-07 — Load test harness and first capacity run (PERF-01, PERF-02)
- Done: `harness/load/` — disposable copy of the production stack with synthetic data, k6 step search,
  production watchdog, results in .harness/state/load and harness/load/results/.
- Verified: run on the production host in a quiet period: live timing 400 viewers OK, 600 fails (p95 4 s,
  backend CPU-bound) → PERF-01 failing; registrations ≥ 32/s, all stored once → PERF-02 passing.
  Production backend ≤ 4 % CPU during the run, watchdog never triggered.
- Next: PERF-01 — cache the /races/live payload for a few seconds, re-run `harness/load/run.sh live`.
- Blocked / decisions needed: none.

## 2026-11-07 — CI/CD live; weekend block removed (HAR-05)
- Done: first production deployment 08befe1 -> 721a036 (manual run of deploy-main.sh), GitHub deploy job
  connected and re-ran green. Owner removed the weekend block: only the owner merges to main and decides when
  to deploy. Deploy lock moved from /tmp to the state dir (a root-owned /tmp lock from the agent's dry-runs
  had blocked the first run). Calendar empty-state fix (fd39eac) went through dev -> test.
- Verified: shellcheck clean; dry-run on a Saturday without flag deploys, unhealthy -> rollback; production
  /health 200, season API reports the migrated is_current flag.
- Next: HAR-04 Playwright e2e suite; mount the repo root in harness/lib/backend-tests.sh so the API contract
  test also runs locally (ask first, harness/lib).
- Blocked / decisions needed: none.

## 2026-11-07 — Production deployment triggered by merge to main (HAR-05)
- Done: owner's decision — no timer; merging PR dev -> main deploys. CI job `deploy` (needs frontend, backend,
  harness; environment `production`, optional required reviewers) connects with a key whose authorized_keys
  entry forces deploy/prod/ssh-deploy.sh (accepts only `deploy <40-hex sha>`), which runs deploy-main.sh:
  tip-of-main check, CI gate (shared deploy/lib/ci-gate.sh), weekend block, DB dump, pred-<sha> image tags,
  3-min health check, automatic rollback of images + code (not DB), failed-commit marker. Runs on main are
  never cancelled; hangup is ignored so a dropped connection cannot kill a build.
- Verified: shellcheck clean; workflow parses; dry-run with stubbed docker/curl — weekend, older sha skipped,
  unknown sha, CI pending, CI failed, unhealthy -> rollback, retry of failed commit, healthy deploy, nothing new;
  forced-command filter rejects anything but `deploy <sha>`; `harness/tests/run.sh` PASS.
- Next: owner sets up environment, key and secrets (deploy/prod/README.md), first deployment manual.
- Blocked / decisions needed: owner of the production checkout not verified by the agent (guard).

## 2026-11-07 — CI workflow (HAR-05)
- Done: `.github/workflows/ci.yml` — frontend (lint, style/import rules, vitest, build), backend (pytest on a
  MySQL 8 service container, app user limited to jmlpcz_test) and harness self-test. Runs on push to dev and on
  PRs to dev and main (owner's flow: local work → push dev → CI → auto-deploy to test → browser check → PR dev→main).
  `deploy/test/auto-deploy-dev.sh` deploys a dev commit only after all three jobs succeeded on it.
- Verified: YAML parses; `harness/tests/run.sh` PASS; CI gate dry-run: no runs → wait, unknown → no deploy.
  First GitHub run: backend red — test_api_contract.py runs only with the frontend present (skipped in
  harness/lib/backend-tests.sh, which mounts backend/app only) and misread `/standings${query}` as a path.
  Fixed the path-shape helper (+ test); full backend suite with the whole repo: 801 passed, 0 skipped.
- Known: local backend-tests.sh still skips the contract test; mount the repo root there (harness/lib, ask first).
- Next: make `frontend`, `backend`, `harness` required status checks in the main ruleset; then HAR-04.
- Blocked / decisions needed: none.

## 2026-11-07 — Agent harness, phase 1–3 (HAR-01)
- Done: AGENTS.md as canonical entry point with nested AGENTS.md for backend, frontend and the offline layer;
  CLAUDE.md files import them. Architecture and design rules live in those AGENTS.md files; no docs/ folder
  (owner's decision: no documentation folder in the application repo).
  `.claude/` gained shared settings (permissions, hooks), subagents (code-reviewer, offline-auditor,
  design-reviewer, browser-verifier) and workflow skills (/next, /checkpoint, /review).
  `harness/` gained init.sh, verify.sh (fast/full), a throwaway-MySQL backend test runner, this log and
  features.json. Server-specific details moved to the gitignored CLAUDE.local.md before the repo goes public.
  Removed docs/ (superpowers plans, old Czech README/runbook), .github prompt, and the unused local dev
  setup (docker-compose.yml, build.sh, rebuild.sh, docker/mysql/init). Production and test compose files stay.
- Verified: `harness/tests/run.sh` PASS (guard 25 block / 23 allow cases); `harness/verify.sh full` PASS —
  eslint, style rules, frontend 1247 tests, backend 799 passed / 1 skipped on throwaway MySQL, build (~6 min).
- Known: `npm run check:orphans` flags `src/pdf/liza/testHelpers.js` (imported only by tests) — not in verify until fixed.
- Next: HAR-04 Playwright e2e suite (start with the offline timekeeper day, TK-03), then HAR-05 CI, HAR-06 evals.
- Blocked / decisions needed: `db/init_exact.sql` seeds `admin@jmlp.cz` / `admin123`; confirm production
  no longer accepts it before publishing. Git history was not rewritten; it contains placeholder secrets only.
