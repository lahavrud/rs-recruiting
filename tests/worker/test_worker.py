"""Worker dispatch: unknown tasks must never be acked (#1078); SES events (#1286)."""

import asyncio
import json

import pytest

from rs_shared.core.task_contract import TaskName
from rs_shared.core.tasks import TASK_REGISTRY
from rs_worker import worker


async def test_unknown_task_raises_so_message_is_not_deleted():
    body = json.dumps({"task": "task_this_worker_has_never_heard_of"})

    with pytest.raises(worker.UnknownTaskError) as exc_info:
        await worker._process_message(body)

    assert str(exc_info.value) == "task_this_worker_has_never_heard_of"


async def test_known_task_runs_and_returns_its_name(monkeypatch):
    calls: list[dict] = []

    async def fake_sweep(**kwargs):
        calls.append(kwargs)

    monkeypatch.setitem(TASK_REGISTRY, TaskName.SWEEP_EMAIL_OUTBOX, fake_sweep)

    body = json.dumps({"task": TaskName.SWEEP_EMAIL_OUTBOX})
    assert await worker._process_message(body) == TaskName.SWEEP_EMAIL_OUTBOX
    assert calls == [{}]


# ---------------------------------------------------------------------------
# SES events queue (#1286): its own loop, never the task dispatcher
# ---------------------------------------------------------------------------


class _FakeSqs:
    """Hands out one batch per queue, then stops the worker."""

    def __init__(self, stop_event: asyncio.Event, batches: dict[str, list[str]]):
        self.stop_event = stop_event
        self.batches = batches
        self.received: list[dict] = []
        self.deleted: list[tuple[str, str]] = []

    async def receive_message(self, **kwargs):
        # A real long poll suspends; without this yield one loop would spin and
        # starve the other.
        await asyncio.sleep(0)
        self.received.append(kwargs)
        bodies = self.batches.pop(kwargs["QueueUrl"], [])
        if not self.batches:
            self.stop_event.set()
        return {
            "Messages": [
                {"Body": b, "ReceiptHandle": f"receipt-{i}"}
                for i, b in enumerate(bodies)
            ]
        }

    async def delete_message(self, QueueUrl, ReceiptHandle):  # noqa: N803 (boto3 names)
        self.deleted.append((QueueUrl, ReceiptHandle))


async def test_ses_event_is_deleted_only_when_handled(monkeypatch):
    async def handle(body):
        if body == "bad":
            raise ValueError("unreadable")
        return 1

    monkeypatch.setattr(worker, "handle_ses_event_message", handle)
    stop = asyncio.Event()
    sqs = _FakeSqs(stop, {"events-url": ["good", "bad"]})

    await worker._poll_ses_events(sqs, "events-url", stop)

    # The failed one stays for redelivery, and then the events DLQ.
    assert sqs.deleted == [("events-url", "receipt-0")]
    assert sqs.received[0]["QueueUrl"] == "events-url"


async def test_an_ses_event_on_the_task_queue_would_never_be_acked():
    """Why the events have their own queue: the dispatcher cannot read them."""
    body = json.dumps({"Type": "Notification", "Message": "{}"})
    with pytest.raises(KeyError):
        await worker._process_message(body)


class _FakeSession:
    def __init__(self, sqs):
        self.sqs = sqs

    def client(self, *_args, **_kwargs):
        sqs = self.sqs

        class _Ctx:
            async def __aenter__(self):
                return sqs

            async def __aexit__(self, *exc):
                return False

        return _Ctx()


@pytest.mark.parametrize("events_url", ["", "events-url"])
async def test_run_polls_the_events_queue_only_when_configured(monkeypatch, events_url):
    stop = asyncio.Event()
    batches = {"tasks-url": []}
    if events_url:
        batches[events_url] = []
    sqs = _FakeSqs(stop, batches)
    monkeypatch.setattr(worker.settings, "sqs_queue_url", "tasks-url")
    monkeypatch.setattr(worker.settings, "ses_events_queue_url", events_url)
    monkeypatch.setattr(worker.aioboto3, "Session", lambda: _FakeSession(sqs))

    await asyncio.wait_for(worker.run(stop), timeout=5)

    polled = {r["QueueUrl"] for r in sqs.received}
    assert polled == ({"tasks-url", "events-url"} if events_url else {"tasks-url"})
