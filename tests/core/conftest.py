"""Fixtures shared by the email outbox and email task tests."""

from unittest.mock import AsyncMock, patch

import pytest

from rs_shared.core.services.email import SendResult


@pytest.fixture
def outbox_db(session_local_factory):
    """Point the task's own async_session at the test database.

    send_outbox_email_task opens its own sessions (it runs in the worker, not a
    request), so the test DB has to be injected at that seam.
    """
    # The sender lives in email_tasks; the sweeper stays in tasks. Patch both.
    with (
        patch("rs_shared.core.email_tasks.async_session", session_local_factory),
        patch("rs_shared.core.tasks.async_session", session_local_factory),
    ):
        yield


@pytest.fixture
def fake_provider():
    """A provider that reports success without touching the network."""
    provider = AsyncMock()
    provider.send_email.return_value = SendResult(sent=True, message_id="ses-test-id")
    with patch("rs_shared.core.email_tasks.get_email_provider", return_value=provider):
        yield provider
