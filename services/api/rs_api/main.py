import asyncio
import logging
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import sentry_sdk
from fastapi import FastAPI, Request
from fastapi import routing as fastapi_routing
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from pythonjsonlogger import json as jsonlogger
from sentry_sdk.integrations.logging import ignore_logger
from slowapi.errors import RateLimitExceeded

from rs_api.api import analytics, sentry_tunnel, seo
from rs_api.api.admin import (
    application_notes as admin_application_notes,
)
from rs_api.api.admin import (
    application_resume as admin_application_resume,
)
from rs_api.api.admin import (
    applications as admin_applications,
)
from rs_api.api.admin import (
    candidates as admin_candidates,
)
from rs_api.api.admin import (
    companies as admin_companies,
)
from rs_api.api.admin import (
    company_counts as admin_company_counts,
)
from rs_api.api.admin import (
    company_page as admin_company_page,
)
from rs_api.api.admin import (
    decline_email as admin_decline_email,
)
from rs_api.api.admin import (
    invites as admin_invites,
)
from rs_api.api.admin import (
    job_application_counts as admin_job_application_counts,
)
from rs_api.api.admin import (
    jobs as admin_jobs,
)
from rs_api.api.admin import (
    overview as admin_overview,
)
from rs_api.api.admin import (
    profile as admin_profile,
)
from rs_api.api.auth import (
    activation,
    candidate_registration,
    invites,
    password_change,
    password_reset,
    registration,
)
from rs_api.api.auth import (
    login as auth,
)
from rs_api.api.auth import mfa as auth_mfa
from rs_api.api.auth import sessions as auth_sessions
from rs_api.api.auth import sessions_alias as auth_sessions_alias
from rs_api.api.candidate import account_deletion as candidate_account_deletion
from rs_api.api.candidate import applications as candidate_applications
from rs_api.api.candidate import data_export as candidate_data_export
from rs_api.api.candidate import profile as candidate_profile
from rs_api.api.company import jobs as company_jobs
from rs_api.api.company import profile as companies
from rs_api.api.company import resumes
from rs_api.api.public import applications as candidates
from rs_api.api.public import email_preferences as public_email_preferences
from rs_api.api.public import jobs as public
from rs_api.infrastructure.dependencies import client_ip
from rs_api.infrastructure.middleware import (
    OriginVerifyMiddleware,
    RequestIdFilter,
    RequestMiddleware,
    SecurityHeadersMiddleware,
)
from rs_shared.core.infrastructure.config import settings, validate_settings
from rs_shared.core.infrastructure.database import engine, init_db, warm_up_pool
from rs_shared.core.infrastructure.health import run_health_checks
from rs_shared.core.infrastructure.process_metrics import (
    start_memory_log,
    stop_memory_log,
    track_event_loop,
)
from rs_shared.core.infrastructure.telemetry import (
    configure_telemetry,
    shutdown_telemetry,
)

if settings.sentry_dsn:
    try:
        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            environment=settings.environment,
            release=os.environ.get("SENTRY_RELEASE"),
            traces_sample_rate=0.0,
            send_default_pii=False,
        )
        # The OTLP exporter logs ERROR when the Alloy sidecar is unreachable
        # (each deploy's task shutdown emits a burst). That is a telemetry
        # gap, not an app error — it still reaches stdout/CloudWatch, and a
        # real sidecar outage shows up as missing data in Grafana.
        ignore_logger("opentelemetry.exporter.otlp.proto.grpc.exporter")
    except Exception as _sentry_err:
        # A misconfigured DSN must never crash the server.
        import logging as _logging

        _logging.getLogger(__name__).error(
            "Sentry init failed (check SENTRY_DSN in SSM): %s", _sentry_err
        )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    # skip_dep_check: instrumentor still caps sqlalchemy<2.1 (it works via
    # engine events, unchanged in 2.1). Without it, instrument() is a no-op.
    SQLAlchemyInstrumentor().instrument(engine=engine.sync_engine, skip_dep_check=True)
    validate_settings()
    await init_db()
    # Fill the connection pool up front so early requests don't each pay a
    # cold TCP+TLS connect to RDS on the request path.
    await warm_up_pool()
    track_event_loop(asyncio.get_running_loop())
    start_memory_log()
    yield
    stop_memory_log()
    shutdown_telemetry()


def _configure_logging() -> None:
    """Set up JSON structured logging on the root logger.

    In production, every log line is a JSON object so CloudWatch Logs Insights
    can parse fields natively (filter level="ERROR", stats by endpoint, etc.).
    In development the same JSON format is used for consistency; pipe through
    `jq` locally if you prefer pretty output.
    """
    handler = logging.StreamHandler()
    formatter = jsonlogger.JsonFormatter(
        fmt="%(asctime)s %(levelname)s %(name)s %(request_id)s"
        " %(otelTraceID)s %(otelSpanID)s %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S",
    )
    handler.setFormatter(formatter)
    # Filter on the handler (not the logger) so it runs for propagated messages
    # from child loggers — logger-level filters are skipped during propagation.
    handler.addFilter(RequestIdFilter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(settings.log_level.upper())


_configure_logging()

# Must run after _configure_logging() — LoggingInstrumentor adds a handler to
# the root logger that bridges stdlib logging to the OTLP log exporter, and
# _configure_logging() replaces root.handlers wholesale.
configure_telemetry("rs-recruiting-api")

logger = logging.getLogger(__name__)


# FastAPI 0.137+ stores include_router entries as internal _IncludedRouter
# objects without a .path attribute. opentelemetry-instrumentation-fastapi
# expects .path during partial route matches, which raises AttributeError in
# tests and request handling. Provide a compatibility .path shim until the
# instrumentation package supports this FastAPI router shape natively.
_included_router = getattr(fastapi_routing, "_IncludedRouter", None)


def _included_router_path(router: object) -> str:
    include_context = getattr(router, "include_context", None)
    try:
        prefix = getattr(include_context, "prefix", "")
    except AttributeError:
        return ""
    return prefix or ""


if _included_router is not None and not hasattr(_included_router, "path"):
    _included_router.path = property(_included_router_path)  # type: ignore[attr-defined]  # monkeypatching a property onto FastAPI's APIRoute class; stubs don't model this


class _HealthCheckLogFilter(logging.Filter):
    # Route 53 polls /health every 30s, which would otherwise add ~2.8k
    # GET /health 200 lines/day to CloudWatch — pure noise that crowds out
    # real signal during incident triage.
    def filter(self, record: logging.LogRecord) -> bool:
        return "/health" not in record.getMessage()


logging.getLogger("uvicorn.access").addFilter(_HealthCheckLogFilter())
logging.getLogger().addFilter(RequestIdFilter())


app = FastAPI(title="RS Recruitment API", lifespan=lifespan)
app.add_middleware(RequestMiddleware)
FastAPIInstrumentor().instrument_app(app)


@app.exception_handler(RateLimitExceeded)
async def _rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    logger.warning(
        "rate_limit_hit", extra={"path": request.url.path, "ip": client_ip(request)}
    )
    return JSONResponse(status_code=429, content={"detail": "too_many_requests"})


# Configure CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
    # Lock responses say how long they last; readable cross-origin too.
    expose_headers=["Retry-After"],
)

# CloudFront origin verification — registered last so it runs OUTERMOST
# (Starlette middleware executes in reverse registration order): direct-to-
# origin probes are 403'd before CORS, instrumentation, or APM logging see
# them. No-op unless ORIGIN_VERIFY_SECRET is set (prod web task only).
app.add_middleware(OriginVerifyMiddleware, secret=settings.origin_verify_secret)

# Defensive response headers — registered last so it runs OUTERMOST and rides
# out on every response, including the OriginVerify 403 and CORS preflight. HSTS
# is emitted only in deployed HTTPS environments (never over plaintext dev http).
app.add_middleware(
    SecurityHeadersMiddleware,
    hsts=settings.environment in ("prod", "staging"),
)

# Include routers
app.include_router(auth.router)
app.include_router(auth_sessions.router)
app.include_router(auth_sessions_alias.router)
app.include_router(auth_mfa.router)
app.include_router(registration.router)
app.include_router(candidate_registration.router)
app.include_router(activation.router)
app.include_router(password_reset.router)
app.include_router(password_change.router)
app.include_router(invites.router)
app.include_router(admin_companies.router)
app.include_router(admin_company_counts.router)
app.include_router(admin_company_page.router)
app.include_router(admin_invites.router)
# Must precede admin_jobs: its /jobs/{job_id} would capture
# /jobs/application-counts and answer 422.
app.include_router(admin_job_application_counts.router)
app.include_router(admin_jobs.router)
app.include_router(admin_overview.router)
app.include_router(admin_applications.router)
app.include_router(admin_application_notes.router)
app.include_router(admin_decline_email.router)
app.include_router(admin_application_resume.router)
app.include_router(admin_candidates.router)
app.include_router(admin_profile.router)
app.include_router(companies.router)
app.include_router(company_jobs.router)
app.include_router(candidate_profile.router)
app.include_router(candidate_data_export.router)
app.include_router(candidate_account_deletion.router)
app.include_router(candidate_applications.router)
app.include_router(public.router)
app.include_router(candidates.router)
app.include_router(candidates.jobs_apply_router)
app.include_router(public_email_preferences.router)
app.include_router(resumes.router)
app.include_router(sentry_tunnel.router)
app.include_router(analytics.router)
app.include_router(seo.router)


# Public readiness probe: 200 only when every dependency is reachable. Polled
# by the ECS container health check, Route 53 and the deploy smoke check; a
# 503 takes the task out of service discovery and, during a deploy, counts
# toward the circuit breaker's rollback. Deliberately a comment, not a
# docstring: FastAPI would publish a docstring in the public OpenAPI spec.
# The body is safe to expose: see rs_shared.core.infrastructure.health.
@app.get("/health")
async def health_check() -> JSONResponse:
    checks = await run_health_checks()
    healthy = all(result != "fail" for result in checks.values())
    return JSONResponse(
        status_code=200 if healthy else 503,
        content={
            "status": "ok" if healthy else "fail",
            "environment": settings.environment,
            "checks": checks,
        },
        headers={"Cache-Control": "no-store"},
    )
