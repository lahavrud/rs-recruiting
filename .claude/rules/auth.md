# Auth Rules

## Token model
- Access token: 10min TTL, stored in `localStorage`
- Refresh token: 1-day TTL (30 days with "remember me"), HttpOnly cookie, **single-use** — deleted on use and on logout
- Multi-session: one `RefreshToken` row per session; users list/revoke sessions via `GET /auth/sessions`, `DELETE /auth/sessions/{id}`, `DELETE /auth/sessions/others` ("sign out everywhere else", what the SPA uses) and `DELETE /auth/sessions` (revokes every session including this one; kept for compatibility). Revoking deletes the row directly (never through the replay-nuke path, which would kill the user's other sessions). The handlers' own responses are `Cache-Control: no-store`, including their 404/409; a 401 from `get_current_user` or a 429 from the limiter is built elsewhere and isn't.
- **Anything that reads the refresh cookie lives under `/auth`.** The cookie is `Path=/auth`, so the browser never sends it to `/api/...`; sessions once sat at `/api/auth/sessions` and `is_current` was always false because of it. CloudFront and the vite proxy pass `/auth/*` and `/api/*` through 1:1, with no rewrite. Do not widen the cookie path: existing browsers would keep the old `/auth` cookie next to the new one, the stale one is read first, and the replay check then nukes every session. `/api/auth/sessions*` survives only as a deprecated alias for list / revoke one / revoke all (`sessions_alias.py`: delete it, its include in `main.py` and its test one release after the `/auth/sessions` SPA ships). `/others` is deliberately not aliased: the cookie never reaches `/api`, so it could only answer 409. There is one reader, `read_refresh_cookie` in `rs_api/api/auth/refresh_cookie.py` (handlers take `RefreshCookie`; `REFRESH_COOKIE` is the one name; the module also sets and clears the cookie). The guard in `tests/api/auth/test_refresh_cookie.py` finds every route using it by identity and fails for any outside `/auth` except the two exact alias paths, and its AST check fails if anything else in `services/` or `libs/` touches `.cookies`, the cookie's name, `Cookie()` or the raw `Cookie` header. Read the cookie only through `RefreshCookie`.
- `DELETE /auth/sessions/others` identifies this device by the refresh cookie. After the session lock (below), the cookie row is locked `FOR UPDATE` and must be unexpired, so a refresh rotating it in another tab can't have its new row deleted (the rotation waits, or already won and we answer 409). A missing, unknown or expired cookie is 409 `current_session_unknown` and deletes nothing (never degrade into log-out-everywhere). It keeps the current row untouched, so a verified admin session stays `mfa_verified` (no re-MFA). Revoking your own row via `DELETE /auth/sessions/{id}` also clears the cookie.
- Password reset deletes **all** of the user's refresh tokens; password change deletes all **except** the session that submitted the change. Both also clear the MFA code lock and delete pending MFA login challenges.
- Password change for a user with MFA on (every enrolled admin) also needs a current authenticator code (`mfa_code`), checked after the password (a wrong password never burns a code) and after the session lock (claiming the step locks `user_mfa`; the reset flows take `user` first). A wrong code counts toward the MFA lock (`context=password_change`); a missing one is 401 `invalid_mfa_code` uncounted; a locked account is 429 before the password is checked. The SPA's interceptor never refreshes and resends a 401 `current_password_incorrect` or `invalid_mfa_code`.
- No blacklist — short access TTL is the post-logout tolerance window
- Refresh rotation: delete consumed token, issue new pair; replay of a consumed token nukes all the user's refresh tokens

## Session lock: rotation vs revocation (#1252)
At READ COMMITTED a revoking `DELETE` skips a row that a refresh on another device has inserted but not yet committed, so "sign out other devices" answered 204 while that session lived on. Every transaction that rotates or revokes a user's sessions therefore locks that user's `"user"` row first:
- **Rotation** (`refresh_user_tokens`) takes `FOR SHARE` through the user SELECT it already runs (no extra round trip). It read its token row before the lock, so it consumes it with a conditional `DELETE … RETURNING` and answers 401 if a revocation got there first. Rotating from that stale read is exactly the bug. Two tabs refreshing one token: the loser gets 401.
- **Logout** consumes the same way: `FOR SHARE` on the user row, then `DELETE … RETURNING` its token row, then the `usedrefreshtoken` hash only if a row came back (a refresh in another tab may have consumed it).
- **Revocation** takes `FOR NO KEY UPDATE` via `lock_user_sessions` / `revoke_user_sessions` (`services/auth/session_lock.py`): revoke-others, revoke-one, revoke-all, password change and reset, the replay nuke and the break-glass reset. Not `FOR UPDATE`: that would also block the FK checks of every login's insert. Use `revoke_user_sessions` for any new delete-by-user of `refreshtoken`. Revoke-one answers 404 if its target rotated first: that row really is gone, and the list shows the new one.
- **The user row before any token row, always.** A refresh holds the user row and then waits on its token row, so a transaction that locks a token row first and then the user row deadlocks against it. Account deletion already follows the order (`DELETE user` cascades to `refreshtoken`).
- **Then the token row before its `usedrefreshtoken` hash.** Refresh and logout of one token both delete the row and insert the hash; done in opposite orders they deadlock. And a consumer that deletes its token row without holding the user row deadlocks with account deletion, because the hash insert's FK check then waits on the user row the deletion holds.
- **No bcrypt under the lock**: every refresh of that user waits for it. Password change and reset hash first, then lock.
- **The replay nuke runs on its own connection**, while the request's session waits for it. It must run before the refresh takes `FOR SHARE`: Postgres can't see a wait that goes through Python, and no statement or lock timeout is configured. Its session sets `lock_timeout = 5s`, so a regression errors instead of hanging.
- MFA enrolment's revocation doesn't take the lock: a pre-enrolment session that rotates past it isn't `mfa_verified`, so it is refused anyway (see below).
- `assert_session_lock_first` (`tests/conftest.py`) checks the order from the recorded SQL; each flow has such a test plus race tests for both orderings.

## Login throttling (not account lockout)
Failed logins are throttled per **(email, client IP)** in the `login_throttle` table (`services/auth/login_throttle.py`): 5 free failures, then that pair alone is blocked 1 → 2 → 4 → 8 → 15 min (capped), even for the correct password. The same account from any other address is never blocked. Never reintroduce a per-account lock — it let anyone who knew an email lock its owner out.
- Unknown emails are throttled identically (a 429 must not reveal account existence); the email is stored only as an HMAC.
- Counters reset on success from the pair, on password reset (all pairs), and after 24h quiet; the nightly cleanup deletes stale rows.
- Cross-IP backstop is **alert-only** (`login_account_under_attack` at ≥100 failures/hour), by design.
- The throttle writes through its own session; in tests its writes are stubbed unless the test is marked `@pytest.mark.real_login_throttle`.

## Audit rows
Every login writes `user.login`; a wrong password on a real account writes `user.login_failed` inside the throttle's own transaction (stubbed with it in tests); refresh-token replay writes `user.session_replay` inside the nuke's session; a wrong MFA code writes `mfa_verify_failed` inside the lock count's session. Those own-session rows use `record_audit_event_best_effort` (a SAVEPOINT): an audit failure must never undo the nuke or the throttle count. Unknown emails get no row, and no row ever holds an email.
- The old `user.failed_login_attempts` / `locked_until` columns are no longer mapped on `User`; the migration that drops them ships one release later (#1186), because the deploy migrates before old tasks stop selecting them.

## Two-factor auth (TOTP, admins)
Admins must have TOTP (#1177): `services/auth/mfa.py` (enrolment, status), `mfa_challenge.py` (the login code step), `_mfa_codes.py` (code checks, recovery codes), `_mfa_lockout.py` (per-account lock), `_mfa_notify.py` (owner emails); tables `user_mfa`, `mfa_recovery_code`, `mfa_challenge`, plus `refreshtoken.mfa_verified`.
- **Two checks, both from the DB, never a token claim.** `get_current_user` refuses (401 `session_revoked`) any session of an MFA user whose refresh row isn't `mfa_verified`, and `refresh_user_tokens` won't rotate one. `get_current_admin` 403s `mfa_enrollment_required` until enrolment is confirmed; only the enrolment endpoints use `get_current_admin_pre_mfa`. The JWT `mfa` claim mirrors the session flag for the SPA's routing only.
- Only the code step (`issue_session(..., mfa_verified=True)` from `/auth/mfa/verify`) and the enrolment (its own session) set `mfa_verified`; rotation carries it. Login for an MFA user returns `mfa_required` + a 5-minute challenge and **no** token or cookie. All login token issuance goes through `issue_session`, so `login_success` and the `user.login` audit mean "got in".
- Confirming enrolment revokes every other session. Accepted bootstrap trust: until an admin enrols, whoever holds the password (or a pre-enrolment session) can enrol their own authenticator; the owner is emailed on enrolment, every other session ends, and break-glass undoes it.
- Challenge attempts are reserved with one conditional UPDATE in their own session *before* the code is checked (cap 5, no concurrent overrun); success consumes the challenge with a conditional DELETE (two right answers can't both log in).
- Replay: a code's time-step must be greater than `last_used_step`, claimed atomically. ±1 step skew.
- A wrong code counts per account (5 free, then the code step is locked 5 → 10 → 20 → 40 → 60 min, cleared only by a right code, a password reset/change or the break-glass reset) and per (email, IP) in the login throttle. That includes the code for regenerating recovery codes. The wrong code that locks answers 429 `mfa_locked` at once; lock 429s carry `Retry-After` (seconds), which the SPA shows as minutes. The time-step claim re-checks the lock, so a burst can't race past it. A new challenge replaces the user's earlier one. The per-IP throttle alone isn't enough: a correct password clears its pair. Writes go through their own sessions (tests point `mfa_challenge._session_factory` and `_mfa_lockout._session_factory` at the test DB).
- The owner is emailed on enrolment, recovery-code use (with codes left), regeneration, the first lock of a run, and a break-glass reset.
- Secrets are Fernet-encrypted and recovery codes HMAC-hashed, with per-purpose keys derived from `MFA_ENCRYPTION_KEY` (SSM, required in prod, not in the DB). Rotating it forces every user to re-enrol.
- MFA responses and token-issuing responses are `Cache-Control: no-store`.
- No self-disable. Break-glass is `scripts/reset_mfa.py --operator … --reason …`: `docs/runbooks/mfa-reset.md`.
- The nightly cleanup deletes expired challenges and enrolments left unconfirmed for 7 days (`purge_stale_mfa_rows`).

## Rate limiting (slowapi)
The `@limiter.limit` decorators in `services/api/rs_api/api/auth/` are the source of truth. Current limits:

| Endpoint | Limit |
|---|---|
| login | 5/minute |
| refresh | 30/minute |
| register (company + candidate) | 3/hour |
| activate · resend-activation · password change · forgot-password | 5/hour |
| reset-password | 10/hour (validate: 30/hour) |
| sessions: list / revoke one / revoke all / revoke others | 60 / 30 / 10 / 10 per minute (list, revoke all and revoke others are one bucket per route, shared with the alias; revoke one is slowapi's default per-URL bucket, so each session id has its own 30/minute) |
| mfa verify | 10/minute |
| mfa enrol start / confirm | 10/hour |
| mfa recovery-codes | 5/hour |
| mfa status | 60/minute |

Never surface the raw slowapi detail string (`"5 per 1 minute"`) in the UI — map to a Hebrew error key.

## Activation flows

**Company:** admin approves invite → activation email → `/activate?token=` → 48h TTL → user activated + company profile linked

Company registration requires a pending, unexpired invite (`validate_invite_token`, then `mark_invite_used` in the same transaction). In tests both endpoints' validation is stubbed (any token is valid) unless the test is marked `@pytest.mark.real_invite_tokens`; build the rows with the `make_invite` fixture.

**Candidate:** `/register-candidate` → activation email (24h TTL) → `/activate?token=` → `CandidateProfile` created + consent (timestamp, policy version, IP, UA) written from the activation request, not the registration request

- Unactivated login (any role): `401 detail=account_pending_activation`
- A used activation token on an already-active account: `400 detail=account_already_active` (the SPA offers login). It needs the real token, so it reveals nothing to a prober; a used token on an inactive account stays `invalid_activation_token`.
- Login page surfaces "resend activation" affordance for candidates: `POST /api/auth/candidate/resend-activation`

## AuthContext invariant
Resolves initial state synchronously from `localStorage`, then verifies via `/api/auth/me` on mount. Never block render waiting for the verify call — the sync read is the optimistic state.

## What lives where
- Session logic: `libs/shared/rs_shared/services/auth/session.py`; the session lock: `.../session_lock.py`
- Registration: `libs/shared/rs_shared/services/auth/registration.py` (company) + `.../candidate_registration.py`
- Activation: `libs/shared/rs_shared/services/auth/activation.py`
- Password reset / change: `libs/shared/rs_shared/services/auth/password_reset.py` + `.../password_change.py`
- MFA: `libs/shared/rs_shared/services/auth/mfa.py`, `mfa_challenge.py`, `_mfa_codes.py`, `_mfa_lockout.py`, `_mfa_notify.py`, `mfa_reset.py` (break-glass); router `services/api/rs_api/api/auth/mfa.py`; setup page `frontend/src/pages/admin/MfaSetupPage.tsx`
- Auth API routers: `services/api/rs_api/api/auth/` (incl. `sessions.py` — list/revoke sessions); web infra (auth deps, slowapi limiter): `services/api/rs_api/infrastructure/`
- Route guards: `frontend/src/components/guards/`
