---
name: prod-oneoff-task
description: Run an ad-hoc query, script or backfill against prod data (RDS, SQS) as a one-off ECS Fargate task derived from the live web task-def. Use when something needs the prod DB or queue, which are VPC-only and unreachable from the laptop.
---

# One-off task against prod

Prod RDS is VPC-only: no `psql` from the laptop. Run the code as a one-off Fargate task
built from the **live web task-def**, the same way `_deploy.yml`'s migrate gate does. It
inherits the image, subnets, security groups, task role and SSM secrets (`DATABASE_URL`,
`SQS_QUEUE_URL`), so enqueue helpers push to the real queue instead of running inline.

Reads and writes (backfills, data fixes) are both allowed. Before a run that writes, say
exactly what it will change; auto-mode asks Lahav to approve each prod action anyway.

## Facts

- Account `892512306022`, profile `rs-prod-admin` (Claude's shell doesn't load direnv:
  pass it). Lahav logs in with `aws sso login --profile rs-admin`.
- Cluster `rs-recruiting-prod`; services and task-def families `rs-recruiting-prod-web`
  and `rs-recruiting-prod-worker`.
- The entrypoint is `docker-entrypoint.sh` → `exec gosu appuser "$@"` and
  `/app/.venv/bin` is on `PATH`, so `["python","-c","<code>"]` works and `rs_shared`
  imports. With `python -c`, extra argv entries land in `sys.argv[1:]`.
- `scripts/` is baked into the image, but the deployed image lags `main`: a changed
  script must deploy first, or be inlined with `python -c`.
- In zsh, pass profile and region as `AWS_PROFILE` / `AWS_REGION` env vars: `$P`
  holding flags doesn't word-split.

## Steps

Keep the runner script in the session scratchpad, not the repo.

```bash
set -euo pipefail
export AWS_PROFILE=rs-prod-admin AWS_REGION=us-east-1
CLUSTER=rs-recruiting-prod WEB=rs-recruiting-prod-web FAM=rs-recruiting-prod-oneoff
CODE='print("hello from prod")'          # the Python to run

aws ecs describe-task-definition --task-definition "$WEB" --query taskDefinition --output json |
  jq --arg fam "$FAM" --arg code "$CODE" '
    del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy)
    | .family = $fam
    | .containerDefinitions = [ .containerDefinitions[] | select(.name=="web")
        | .command = ["python","-c",$code]
        | del(.portMappings) | del(.dependsOn) | del(.healthCheck) ]' > td.json
TD=$(aws ecs register-task-definition --cli-input-json file://td.json \
  --query taskDefinition.taskDefinitionArn --output text)
NET=$(aws ecs describe-services --cluster "$CLUSTER" --services "$WEB" \
  --query 'services[0].networkConfiguration' --output json)
TASK=$(aws ecs run-task --cluster "$CLUSTER" --task-definition "$TD" --launch-type FARGATE \
  --network-configuration "$NET" --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$TASK"
aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode'
aws logs get-log-events --log-group-name "/ecs/$WEB" --log-stream-name "web/web/${TASK##*/}" \
  --query 'events[].message' --output text
aws ecs deregister-task-definition --task-definition "$TD" >/dev/null   # clean up
```

Why each `del`: web `dependsOn` names the Alloy sidecar this task drops, so registering
fails; `healthCheck` probes uvicorn's `/health`, which a one-off command never serves.
If `_deploy.yml`'s migrate step changes how it derives the task-def, follow it.

Logs come only from CloudWatch: the task is too short-lived for Grafana, and it has no
Alloy sidecar.

Recipe verified 2026-07-17 (job-embedding backfill), gotchas 2026-11-19.
