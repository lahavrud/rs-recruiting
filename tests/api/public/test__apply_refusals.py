"""Tests for the apply-refusal log line and counter."""

import logging
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy import select

from rs_api.api.public import _apply_refusals
from rs_api.api.public._apply_refusals import recording_refusals, refusal_code
from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.enums import ApplicationStatus, UserRole
from rs_shared.models import Application, Job, User
from tests.conftest import TestSessionLocal

_LOGGER = "rs_api.api.public._apply_refusals"
_RESUME = {"resume": ("resume.pdf", b"%PDF-1.4\x00" * 4, "application/pdf")}
_EMAIL = "refused-twice@example.com"


def _refusals(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.getMessage() == "apply_refused"]


@pytest.mark.parametrize(
    ("detail", "expected"),
    [
        ({"error_code": "already_applied_locked"}, "already_applied_locked"),
        (
            {"error_code": "already_applied_editable", "application_id": 7},
            "already_applied_editable",
        ),
        ({"error_code": "invalid_fields", "fields": ["email"]}, "invalid_fields"),
        ("resume_required", "resume_required"),
        # Anything that isn't an opaque code is never echoed into the log.
        ("Some text with someone@example.com", "other"),
        ({"no_code": True}, "other"),
        (None, "other"),
    ],
)
def test_refusal_code_reads_both_detail_shapes(detail, expected):
    assert refusal_code(HTTPException(status_code=409, detail=detail)) == expected


def test_recording_refusals_logs_counts_and_reraises(caplog):
    counter = MagicMock()
    exc = HTTPException(
        status_code=409, detail={"error_code": "already_applied_locked"}
    )
    with (
        patch.object(_apply_refusals, "_refused_counter", counter),
        caplog.at_level(logging.INFO, logger=_LOGGER),
        pytest.raises(HTTPException) as raised,
    ):
        with recording_refusals(42):
            raise exc

    assert raised.value is exc
    [record] = _refusals(caplog)
    assert record.error_code == "already_applied_locked"  # type: ignore[attr-defined]
    assert record.status_code == 409  # type: ignore[attr-defined]
    assert record.job_id == 42  # type: ignore[attr-defined]
    counter.add.assert_called_once_with(1, {"error_code": "already_applied_locked"})


def test_recording_refusals_ignores_success_and_other_errors(caplog):
    counter = MagicMock()
    with (
        patch.object(_apply_refusals, "_refused_counter", counter),
        caplog.at_level(logging.INFO, logger=_LOGGER),
    ):
        with recording_refusals(1):
            pass
        with pytest.raises(ValueError), recording_refusals(1):
            raise ValueError("not a refusal")

    assert _refusals(caplog) == []
    counter.add.assert_not_called()


async def _add_active_candidate(email: str) -> None:
    async with TestSessionLocal() as session:
        session.add(
            User(
                email=email,
                hashed_password=get_password_hash(
                    "Secret1!"  # pragma: allowlist secret
                ),
                role=UserRole.CANDIDATE,
                is_active=True,
            )
        )
        await session.commit()


async def _set_application_status(
    job_id: int | None, status: ApplicationStatus
) -> None:
    async with TestSessionLocal() as session:
        app_row = (
            await session.execute(
                select(Application).where(Application.job_id == job_id)  # pyright: ignore[reportArgumentType]
            )
        ).scalar_one()
        app_row.status = status
        await session.commit()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error_code",
    ["already_applied_editable", "already_applied_locked", "email_already_registered"],
)
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_409_is_logged_and_counted_once_without_personal_data(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
    caplog,
    error_code: str,
):
    """Each 409 is logged and counted once with its code and the job only:
    no email, name, phone or file key anywhere on the record."""
    mock_enqueue_email.return_value = "test-job-id"
    form = {
        "full_name": "Refused Twice",
        "email": _EMAIL,
        "phone": "050-555-5555",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    url = f"/api/jobs/{published_job.id}/apply"
    if error_code == "email_already_registered":
        await _add_active_candidate(_EMAIL)
    else:
        first = await public_client.post(url, data=form, files=_RESUME)
        assert first.status_code == 201
    if error_code == "already_applied_locked":
        await _set_application_status(
            published_job.id, ApplicationStatus.APPROVED_BY_ADMIN
        )

    counter = MagicMock()
    with (
        patch.object(_apply_refusals, "_refused_counter", counter),
        caplog.at_level(logging.INFO, logger=_LOGGER),
    ):
        refused = await public_client.post(url, data=form, files=_RESUME)

    assert refused.status_code == 409
    assert refused.json()["detail"]["error_code"] == error_code
    [record] = _refusals(caplog)
    assert record.error_code == error_code  # type: ignore[attr-defined]
    assert record.status_code == 409  # type: ignore[attr-defined]
    assert record.job_id == published_job.id  # type: ignore[attr-defined]
    counter.add.assert_called_once_with(1, {"error_code": error_code})
    flat = repr(record.__dict__)
    for leaked in (_EMAIL, "Refused Twice", "050-555-5555", "resumes/"):
        assert leaked not in flat


@pytest.mark.asyncio
async def test_legacy_apply_path_logs_refusal_too(
    public_client: AsyncClient,
    published_job: Job,
    caplog,
):
    """``POST /api/candidates/apply`` takes the job id from the form."""
    form = {
        "job_id": published_job.id,
        "full_name": "No Consent",
        "email": "no-consent@example.com",
        "phone": "050-555-5556",
        "privacy_accepted": "false",
        "terms_accepted": "true",
    }
    with caplog.at_level(logging.INFO, logger=_LOGGER):
        resp = await public_client.post(
            "/api/candidates/apply", data=form, files=_RESUME
        )

    assert resp.status_code == 400
    [record] = _refusals(caplog)
    assert record.error_code == "privacy_consent_required"  # type: ignore[attr-defined]
    assert record.job_id == published_job.id  # type: ignore[attr-defined]
