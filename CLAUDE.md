# RS Recruitment — Developer Guide

This file documents **invariants and non-obvious reasoning**, not inventory.
Directory listings and route tables go stale — discover those with `ls`/glob.
When you add something that carries a rule or a surprising constraint, add it
here; don't add entries whose purpose is obvious from the filename.

## Tooling

Prefer the `sigmap` MCP tools for architecture-level questions and cross-file
search. Its index (`.sigmap-cache.json`, gitignored) goes stale after refactors —
if results contradict the filesystem (wrong paths, missing packages), fall back
to direct reads and regenerate with `npx sigmap` (`npx sigmap --setup` installs
a git hook that keeps it fresh).

## Plan mode

Use plan mode before starting any change that touches `alembic/`, `libs/shared/rs_shared/services/auth/`, `.github/workflows/`, `libs/shared/rs_shared/models/`, or `libs/shared/rs_shared/core/task_contract.py`. These areas have non-obvious invariants and hard-to-reverse consequences.

## Path-scoped rules

Load the relevant rule file before planning changes in these areas. (A
PreToolUse hook — `.claude/hooks/inject_rules.sh` — also injects the matching
rule file automatically on the first edit in each area; the list below is its
path map, so keep the two in sync. Still load rules up front when planning.)
Hook logic always goes in a script under `.claude/hooks/` with cases in
`scripts/test_claude_hooks.sh` (the first step of `make check`), never inline
in `settings.json`: two inline hooks once rotted silently for weeks.

- **Frontend** (design system, components, i18n, linting): `.claude/rules/frontend.md`  
  → any change touching `frontend/`
- **Auth** (JWT, sessions, activation flows, rate limiting): `.claude/rules/auth.md`  
  → any change touching `libs/shared/rs_shared/services/auth/` or `services/api/rs_api/api/auth/`
- **Migrations & data model** (alembic, SQLModel, N+1): `.claude/rules/migrations.md`  
  → any change touching `alembic/` or `libs/shared/rs_shared/models/`
- **Task queue & worker** (wire contract, idempotency, boundaries): `.claude/rules/worker.md`  
  → any change touching `libs/shared/rs_shared/core/tasks.py`, `task_contract.py`, `matching.py`, `email_tasks.py`, `scheduled_tasks.py`, or `services/worker/`
- **Tests** (conventions, fixtures, CI): `.claude/rules/tests.md`  
  → any change touching `tests/`
- **Infrastructure & CI/CD** (OIDC, SSM, CI workflows, deploy safety): `.claude/rules/infra.md`  
  → any change touching `.github/workflows/` or `scripts/`

## Tech Stack

- **Frontend**: React 19 + TypeScript + Vite + Tailwind v4
- **Backend**: FastAPI (Python) + SQLModel async + PostgreSQL
- **Auth**: JWT access token in `localStorage` + HttpOnly refresh-token cookie
- **i18n**: react-i18next, Hebrew-only, RTL forced globally via `<html dir="rtl" lang="he">`
- **Routing**: React Router v7

## Backend architecture

A uv workspace of three members: `libs/shared` (`rs_shared`, the framework-free
domain, installed into both images), `services/api` (`rs_api`, FastAPI routers +
web infra) and `services/worker` (`rs_worker`, the SQS consumer). Import roots are
`rs_shared` / `rs_api` / `rs_worker` (no top-level `src.`); see
`docs/service-data-ownership.md`. `rs_shared/services/` holds business logic, one
package per actor (underscore-prefixed modules are package-private); `rs_api/api/`
routers mirror it.

Non-obvious constraints in `core/`:

- `email_quota.py` tracks the daily send count and **warns** as free-tier limits
  approach — no hard enforcement; the provider's own 429 is the backstop.
- `file_validation.py` does magic-byte validation on uploads (blocks
  extension-spoofing, e.g. `malware.exe` renamed to `resume.pdf`). The FastAPI
  `UploadFile` wrapper over it is `rs_api/api/uploads.py`. A DOCX is a ZIP, so
  its check is `docx_guard.py` (entry count, declared sizes, ratio, XML counted
  by content type as python-docx resolves it, never by name, a real Word main
  part, no macros), run at upload **and** again before CV extraction: a
  289 KB zip bomb once took the 512 MB worker down on every redelivery.
- CV text extraction (`core/services/cv_extraction.py`, `await extract_text`) runs
  in a child process with an address-space limit and a timeout, never in the worker:
  a file that is small to upload can still be expensive to parse, and the worker is
  a 512 MB task whose event loop runs every other task. A failure caused by
  the file returns `""` (logged, no CV content), so the task acks; one that isn't
  the file's (spawn error, a child that can't start, a SIGKILL we didn't send)
  raises `CvExtractionError`, so SQS retries and the DLQ alerts. The parsing code is in
  `rs_shared/extraction/` and must not import `rs_shared.core`, the models, services or the DB/AWS
  libraries (an import-linter contract enforces it; `core/__init__` pulls in the
  database stack, ~90 MB the child can't afford). The limits and
  how they were sized are next to the constants. Callers use `cv_extraction`, never
  `rs_shared.extraction.text` (also a contract).
- `request_context.py` is framework-free on purpose — both services use it for
  log correlation.
- Storage and email are ABC + provider factories (`storage_local` for dev/test,
  `storage_s3` for prod) — code against the abstraction, never a provider.
  Nothing may delete a key referenced by `retained_document`: a deleted
  company's signed contract and signature stay at their original keys,
  belong to no live row, and only the nightly purge deletes them
  (`services/admin/retained_documents.py`, `docs/runbooks/retained-contracts.md`).
- An upload made inside a request registers its own delete with
  `defer_on_rollback` (`transactions.py`) right after it lands: a request that
  fails later leaves no row pointing at the file, and nothing else would ever
  find it. `validate_and_upload_resume` does it for every CV path; a new
  upload path must too. Run the checks that can refuse the request before the
  upload where you can.
- `health.py` backs the public `/health`, which is the ECS container health
  check, the Grafana Synthetic Monitoring uptime probe and the deploy smoke
  check. It returns 503 if any
  dependency a request needs (DB, storage, queue) fails, so a new dependency
  belongs in its `CHECKS`. The body is public: only fixed `ok`/`fail`/`skipped`
  values, never error text, hostnames or resource names. Results are cached
  10s so the endpoint can't amplify load.

### Task queue

Plain async functions registered in `TASK_REGISTRY` (`core/tasks.py`), dispatched
by the SQS worker. `enqueue_*` functions are the producer side: they push JSON to
SQS, or — when `SQS_QUEUE_URL` is unset (local dev) — run the task inline. The
wire format lives once in `core/task_contract.py` and is shared by producer and
consumer so they can't drift. The worker deletes a message on success and leaves
it for redelivery (eventually the DLQ) on failure; SQS is at-least-once, so tasks
must be idempotent. Full rules: `.claude/rules/worker.md`.

Current tasks: `send_outbox_email_task` (in `core/email_tasks.py`),
`sweep_email_outbox_task`, `build_data_export_task` (GDPR export ZIP),
`nightly_cleanup_task` (registry key `purge_expired_candidates`: the nightly
retention purge via EventBridge Scheduler → SQS) and `send_admin_digest_task`
(08:00 Israel admin digest of new applications, also EventBridge → SQS; the only
admin email about applications — there is no per-application one), both in
`core/scheduled_tasks.py`, and `match_candidate_task` (the CV text, in
`core/matching.py`; its Cohere summary only with `CV_SUMMARY_ENABLED`, off).
`embed_job_task` there is a retired no-op that only acks leftover messages.

### Email goes through the outbox

`queue_email(session, ...)` is the producer. It writes an `email_outbox` row in
the **caller's transaction** and defers only the SQS nudge, so committing a
domain change and queueing its email are one atomic act. Two consequences:

- It **must** be called inside a `transactional()` block (it uses
  `defer_after_commit`, which raises outside one). Queueing an email is now a DB
  write — an endpoint that only sends email still needs a transaction.
- A failed SQS enqueue no longer loses the email: the committed PENDING row is
  re-enqueued by `sweep_email_outbox_task`.

The row — not the message — is the unit of idempotency: `claim_for_send` only
claims a PENDING row, so an at-least-once redelivery no-ops. **A row left in
SENDING is never resent** (it may already have reached the provider); the sweeper
logs it CRITICAL for a human instead. That is a deliberate trade of a possible
lost email over a duplicate, and it is why the quota bump shares the mark-sent
transaction — when it had its own, a failed quota write resent the email.

The sweeper runs every 5 minutes on an EventBridge schedule that lives in
`rs-recruiting-infra` (`tofu/modules/sqs/main.tf`, `outbox_sweep`, next to the
nightly purge), so a PENDING row whose nudge was lost goes out within ~20
minutes (15-minute staleness threshold + one tick).

Every email gets `Reply-To: settings.support_email` from the provider (the
sender, noreply@, is an archive nobody reads). Per-email headers (e.g.
`List-Unsubscribe`) are rendered with the body, stored on the row (`headers`,
next to its `email_type`) and put on the message by both providers through
`email_mime.build_mime_message`; SES's simple `SendEmail` can't carry them,
so an email with headers always goes out through `send_raw_email`. Only the
names in `email_mime.ALLOWED_HEADERS` are accepted, with printable-ASCII
values, checked at queue and at send: other headers can rewrite the SMTP
envelope (`Sender`, `Resent-*`).

Addresses SES hard-bounced or that complained are in `email_suppression`:
`insert_email` and `claim_for_send` drop them, and a row with no recipient left
ends `SUPPRESSED`, never sent. SES events reach the worker on their own queue
(`SES_EVENTS_QUEUE_URL`, a second poll loop), never the task queue, whose
dispatcher can't read them. Unsuppressing is manual:
`docs/runbooks/email-suppression.md`.

Status emails a candidate can stop (decline, job closed: `EmailType.opt_out`)
skip an opted-out profile at insert and at claim, like suppression; the token,
links and reasons are in `core/services/email_optout.py`. Rotating
`JWT_SECRET_KEY` breaks the unsubscribe links in emails already sent.

### Email content is blocks, defined once

Each email is an `EmailBlocks` (subject, preheader, blocks) in
`rs_shared/templates/email_types.py`, keyed by email type. `email.render_email`
renders the HTML (inside `emails/_base.html`, which holds the locked logo and
footer) and the plain text from the same blocks, so wording
never lives in two places; services call `build_*_email(...)` and pass
`.as_message()` to `queue_email`. Never add a plain-text literal at a call
site. Whitespace in the HTML is pinned byte for byte by
`tests/templates/snapshots/` (`UPDATE_SNAPSHOTS=1 pytest tests/templates` to
regenerate, then read the diff); the `Para.layout` modes exist only to keep
two old templates' spacing. `EmailType.editable`/`fields` say which types and
placeholders a stored template may use later; nothing reads them yet.

## Frontend architecture

Routing, shells, guards and the frontend invariants are in
`.claude/rules/frontend.md`. Two rules cross the stack: `passwordComplexity.ts`
mirrors the backend password rule, and `useInfiniteList` pairs with the backend's
`CursorPage[T]` envelope. Change both sides together.

## Running Locally

`uv sync` provisions the whole workspace (the root depends on the api + worker
members, so all three packages install editable).

```bash
# Backend inner loop (fast): backing services in containers + uvicorn on the host.
make services            # db + mailpit + localstack (bare `docker compose up -d`)
uv sync && uv run uvicorn rs_api.main:app --reload   # tasks run inline (SQS unset)

# Full containerized split: adds the api + worker images (compose `app` profile).
# `make` builds the shared base then both service images (requires docker buildx):
make up                  # = make images && docker compose --profile app up -d
make logs                # tail api + worker
make down                # stops everything

cd frontend && npm run dev                         # frontend (Vite, :3000)
```

Adding deps: `uv add <pkg> --package rs-recruiting-{shared,api,worker}` (pick the
narrowest member — keep the web stack out of `shared`/`worker`). No
`requirements.txt`. Always commit `uv.lock` after touching any `pyproject.toml`.

Per-member dependency boundaries are enforced by import-linter (contracts in the
root `pyproject.toml`, run via `uv run lint-imports` locally (`make check`) and
in CI).

## GitHub Conventions — MUST follow

Branches and commits: Conventional Commits, `<type>/<short-kebab>` branches.

### Pull requests
Title = Conventional Commit style. Body **must** follow `.github/pull_request_template.md` (Summary / Why / Changes / How to Test / Related Issue). Write `N/A` if no issue. No extra sections.

### Issues
Use matching template from `.github/ISSUE_TEMPLATE/` (`bug_report.md`, `feature_request.md`, `task.md`). Fill every section including Milestone.

## Validation — MUST run before every commit

```bash
uv run ruff check . && uv run ruff format --check .   # backend lint
cd frontend && npx tsc -b --noEmit && npm run lint     # frontend lint (-b: the root tsconfig is solution-style; plain tsc checks 0 files)
```

Before opening a PR, run the full CI-parity gate (adds import-linter, the
validator scripts, and both test suites):

```bash
make check
```

`make check` misses two CI contract gates. After touching anything under
`services/api/rs_api/api/` (even a docstring, which becomes the OpenAPI
description), regenerate and commit both:

```bash
PYTHONPATH=. uv run python scripts/export_openapi.py   # → frontend/openapi.json
cd frontend && npm run gen:types                       # → src/types/generated.ts
```

CI diff-checks both files. A fresh worktree has no `node_modules`: symlink one
from a worktree whose `package-lock.json` matches main (remove the link before
committing) instead of a full `npm ci` on a slow link.
