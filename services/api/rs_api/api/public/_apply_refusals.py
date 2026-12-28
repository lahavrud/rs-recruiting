"""Make refused public applications visible in logs and metrics.

The request log line only carries the status code, so a 409 could not tell
"already applied, still editable" from "already in progress" or "this address
has an account". Every refusal raised inside the apply endpoints is now logged
once (``apply_refused``) and counted (``apply_refused`` counter, by
``error_code``).

The line carries the opaque error code, the status and the job id only: no
email, name, IP or file key, since the submitter is unverified and the email
is the one thing that identifies them.
"""

import logging
import re
from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import HTTPException
from opentelemetry import metrics as otel_metrics

logger = logging.getLogger(__name__)

_refused_counter = otel_metrics.get_meter("rs_api.public.apply").create_counter(
    name="apply_refused",
    description="Public applications refused, by error code",
    unit="1",
)

# Details here are opaque codes (``already_applied_locked``); anything else
# (a future detail carrying text) is logged as "other" rather than echoed.
_CODE_RE = re.compile(r"[a-z_]{1,64}")


def refusal_code(exc: HTTPException) -> str:
    """The opaque error code of an apply refusal, from either detail shape."""
    detail = exc.detail
    if isinstance(detail, dict):
        detail = detail.get("error_code")
    if isinstance(detail, str) and _CODE_RE.fullmatch(detail):
        return detail
    return "other"


@contextmanager
def recording_refusals(job_id: int) -> Iterator[None]:
    """Log and count an ``HTTPException`` raised in the block, then re-raise it."""
    try:
        yield
    except HTTPException as exc:
        code = refusal_code(exc)
        logger.info(
            "apply_refused",
            extra={
                "error_code": code,
                "status_code": exc.status_code,
                "job_id": job_id,
            },
        )
        _refused_counter.add(1, {"error_code": code})
        raise
