# PR Checklist

Run the full pre-PR validation suite for rs-recruiting.

## Steps

1. Run the canonical CI-parity suite (single source of truth — the `check` target in `Makefile`):

   ```bash
   make check
   ```

   It covers backend lint + format, import boundaries (`lint-imports` + `validate_imports.py`), the quality-gate scripts (`check_file_sizes`, `validate_type_hints`, `validate_blocking_io`, `validate_test_files`), frontend types + lint + tests, and the backend test suite. Make stops at the first failure.

   If `ruff format --check` fails, run `uv run ruff format .` to fix, then re-run.

2. For a change to a page or layout, look at it in a browser at desktop (1440) and phone (400) width. Render every list and record page with content longer than the screen (dozens of rows, not the short seed data) and scroll to its end: a page that fits at seed size can still be cut off, with no scrollbar, once it overflows (the company page, 2026-12).

3. If the PR adds, renames or removes a route in `frontend/src/App.tsx` (or
   `pages/admin/legacyRoutes.ts`), the infra repo's CloudFront Function
   allowlist needs the same change in its own PR:
   `rs-recruiting-infra/tofu/modules/edge/templates/edge-router.js` (`ROUTES`,
   plus `STATIC_OG`/`OG_RE` for a crawler-prerendered page). A route missing
   there renders with HTTP 404 and drops out of search. Check it from the app
   repo root, with `rs-recruiting-infra` checked out next to it (sibling
   directories, infra on an up-to-date `main` or your infra branch):

   ```bash
   APP_TSX=$PWD/frontend/src/App.tsx node --test ../rs-recruiting-infra/tofu/modules/edge/tests/edge-router.test.mjs
   ```

   `allowlist matches the SPA router` must pass, not be skipped. From a worktree
   that isn't next to the infra checkout, swap `../rs-recruiting-infra` for the
   infra checkout's path.

4. Report a final summary:

   ```
   ✓/✗ backend lint + format
   ✓/✗ import boundaries
   ✓/✗ quality-gate scripts
   ✓/✗ frontend types + lint + tests
   ✓/✗ backend tests (N passed, N failed)
   ✓/✗ edge route allowlist (if routes changed)
   ```

Do not proceed with PR creation if any check fails.
