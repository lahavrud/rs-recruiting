"""Rate limiting configuration."""

import logging

from fastapi import HTTPException
from limits import parse
from slowapi import Limiter

from rs_api.infrastructure.dependencies import client_ip as _client_ip
from rs_shared.core.infrastructure.config import settings


def _limiter_key(request) -> str:
    """Trusted-proxy-aware rate-limit key.

    Uses the same XFF extraction logic as the ``client_ip`` dependency so
    the limiter cannot be bypassed by spoofing ``X-Forwarded-For`` when the
    peer is not in ``TRUSTED_PROXY_IPS``.
    """
    return _client_ip(request) or "unknown"


def get_limiter() -> Limiter:
    """Get rate limiter instance.

    Disabled in testing mode and in local development; enabled in the deployed
    production and staging environments.
    """
    enabled = not settings.testing and settings.environment in (
        "prod",
        "staging",
    )
    return Limiter(
        key_func=_limiter_key,
        enabled=enabled,
    )


limiter = get_limiter()


logger = logging.getLogger(__name__)

# One bucket per account across every signed-in CV upload (profile upload,
# application edit with a file). Each upload writes to storage and queues a
# summary, and the decorator can't express "per user" (its key sees only the
# request) or "only when a file is attached" (the edit also saves text).
CV_UPLOAD_LIMIT = parse("10/hour")


def enforce_cv_upload_limit(user_id: int) -> None:
    """Count one CV upload for ``user_id``; 429 past ``CV_UPLOAD_LIMIT``.

    Call it before reading the file. Same switch as the decorators (off in
    tests and local dev), same 429 body as ``main._rate_limit_handler``.
    """
    if not limiter.enabled:
        return
    if not limiter.limiter.hit(CV_UPLOAD_LIMIT, "cv-upload", str(user_id)):
        logger.warning(
            "rate_limit_hit", extra={"path": "cv-upload", "user_id": user_id}
        )
        raise HTTPException(status_code=429, detail="too_many_requests")
