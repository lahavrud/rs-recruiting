# AWS & Infrastructure Rules

## Auth model
CI/CD uses OIDC — there are no stored AWS credentials anywhere in this repo. Never add `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` to GitHub secrets, `.env`, or any config file.

## Secrets
All secrets live in SSM Parameter Store as SecureStrings. To read a parameter locally:
```bash
aws ssm get-parameter --name "/rs-recruiting/<param>" --with-decryption
```
Never hardcode a value that should be in SSM. Never commit `.env` files that contain real credentials.

## Production safety
- Never run `alembic upgrade head` directly against the production database — the `_deploy.yml` migrate gate runs it as a one-off ECS task on the released image
- Production deploys only happen through `deliver.yml`'s **manual approval gate** (the `production` GitHub Environment's required reviewer), or a manual `rollback.yml` run. See `docs/release-process.md` for the full flow.
- An ECS rollback restores previous **app code only** — it does not undo a migration. Migrations must stay backward-compatible (expand now, contract a release later).
- One-off tasks against prod data (queries, backfills): the `prod-oneoff-task` skill.

## The prod approval gate

- **Check what's live before any gate action or "what's live" claim:** `gh run list --workflow deliver.yml`, `gh release list` and the ECS task-def. Lahav sometimes approves a gate himself mid-batch (2026-11-29). Treat his approval like your own: watch the run, verify the rollout, report it.
- **Approvals expire silently after 30 days.** Each expiry files a "Delivery failed: <sha>" issue that ran zero steps; check the prod job's step count before treating one as a real failure. From 2026-07-28 to 2026-10-13 nothing shipped this way, and an unapproved gate hid infra #119 breaking the migrate gate.
- **One slot:** a run parked at the gate holds the `deploy-production` concurrency slot, and a newer main commit's run cancels the queued one. So "deploy my merge" really ships main HEAD and everything merged since; check what that includes before approving. Rejecting a stale gate marks the run failed and files a "Delivery failed" issue (close it as noise). Claude's auto-mode blocks rejecting via the `pending_deployments` API, so either approve the stale run or ask Lahav to reject it.
- **`tag-release` 403** ("Resource not accessible by integration"): `GITHUB_TOKEN` can't tag a commit whose `.github/workflows/` differs from main HEAD, which happens when a workflow change merges during a deploy. Prod is deployed; recover with `gh release create vX.Y.Z --target <sha> --generate-notes`. Don't `gh run rerun --failed`: it re-queues the gated `deploy-prod` job.

## CI/CD workflows (`.github/workflows/`)

Trunk-based **continuous delivery**: merge to `main` → CI green → build (by SHA) → ⏸ manual approval → prod → tag `vX.Y.Z` + Release. `main` is the only long-lived branch (no `develop`). (Staging was retired for cost — the build promotes straight to the prod gate; see `deliver.yml` below.)

- `ci.yml` — lint, test, docker-build (change-aware: docs-only PRs skip backend). A green run on a `push` to `main` is what triggers delivery.
- `deliver.yml` — triggered by `ci.yml` **completion** (`workflow_run`) for a `push` to `main` with `conclusion == success`. Builds base + api + worker + alloy (tagged by SHA, pushed to ops ECR), gates prod behind the approval, then tags + creates the GitHub Release. Triggering off CI completion (not raw push) means a commit only ships after its own tests pass. **Staging is retired for cost** — the `deploy-staging` job is commented out (kept in-file for later re-enable); the build promotes straight to `deploy-prod`.
- `_deploy.yml` — reusable (`workflow_call`), environment-agnostic. Currently called by `deliver.yml` once (the production deploy); it was designed to be called once per environment, so re-enabling staging is just uncommenting `deploy-staging` and adding it to `deploy-prod`'s `needs`. Runs under `environment: <env>` (the production gate lives here — one job so there's one approval prompt). Steps: migrate gate (`alembic upgrade head` as a one-off ECS task derived from the live web task-def) → roll web → roll worker (both via the `ecs-roll` action) → frontend (S3 + CloudFront) → smoke check.
- `rollback.yml` — manual. Re-points an ECS service to its previous (or a pinned) task-def revision — break-glass, no rebuild. Its job runs under `environment: <env>` (dispatch from `main`, approve like a deploy): the AWS deploy roles trust only `environment:production` OIDC subjects, so a job without `environment:` cannot assume them.
- `security-audit.yml` — weekly pip-audit for CVEs.
- `stale.yml` — weekly stale-issue sweep (60d stale → 14d close; `P1`/`security`/`icebox` labels exempt).

Composite actions: `build-images` (base + api + worker + alloy → ops ECR), `ecs-roll` (render live task-def with new image + deploy via `aws-actions/amazon-ecs-*`, circuit breaker armed), `deploy-frontend` (build + S3 sync + CloudFront invalidation), `notify-failure` (open a GitHub issue).

When editing workflows:
- Preserve the `detect-changes` job in `ci.yml` — it prevents unnecessary rebuilds
- OIDC permissions block must stay on any job that calls AWS (`id-token: write`, `contents: read`). Prod roles trust only `repo:lahavrud/rs-recruiting:environment:production` and the ops ECR push role only `ref:refs/heads/main` (infra #124): a new prod-AWS job must run under `environment: production`.
- The production approval is a **GitHub Environment required reviewer** (`production` env, `main`-only), configured in repo settings — not in YAML. Don't try to encode it as a workflow step.
- Reusable-workflow secret names must be alphanumeric + underscore (no hyphens) — `_deploy.yml`'s `secrets:` use `ecs_role_arn`, `ops_ecr_registry`, etc.
- Keep the prod approval on a **single** job in `_deploy.yml` — multiple jobs referencing a protected environment each prompt for approval.

## Infrastructure repo
Terraform/OpenTofu lives in a separate repo (`rs-recruiting-infra`). Do not modify infrastructure from this repo.

Images are built once into the **ops account** ECR and pulled cross-account by prod. App-repo secrets the pipeline needs today: `AWS_OPS_ECR_PUSH_ROLE_ARN` + `OPS_ECR_REGISTRY` (build), and `AWS_ECS_DEPLOY_ROLE_ARN` (var) + `AWS_ROLE_ARN` + `S3_FRONTEND_BUCKET` + `CLOUDFRONT_DISTRIBUTION_ID` + `VITE_SENTRY_DSN` (prod).

**Staging is retired** (cost): its cluster/RDS were on-demand scale-to-zero and didn't justify the moving parts. The dormant staging secrets (`AWS_STAGING_ECS_DEPLOY_ROLE_ARN`, `S3_FRONTEND_BUCKET_STAGING`, `CLOUDFRONT_DISTRIBUTION_ID_STAGING`) and infra are only needed if it's re-enabled. **Commenting out the `deploy-staging` job does NOT stop AWS charges** — to actually save cost the staging tofu units in `rs-recruiting-infra` must be destroyed.

## Observability
- Sentry: backend DSN in SSM, frontend DSN in build args
- Alerting is Grafana Cloud: rules, dashboards and the uptime probe are code in the infra repo (`tofu/modules/observability`). The only CloudWatch alarms are the two the worker's SQS-depth autoscaling policy creates; they scale, they don't page.
- Inspector2 scans ECR images on push
- To investigate prod, query Grafana Cloud first (Loki, Tempo, Mimir; RDS metrics are scraped in too), not `aws logs`. Endpoints and the token recipe: the `grafana-query` skill in `rs-recruiting-infra`. CloudWatch is for what Grafana lacks (ECS config, one-off task logs).
