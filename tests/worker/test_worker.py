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


class _FailingEventsSqs:
    """The task queue hands out one task; the SES queue's receive raises.

    The task is still running when the SES receive fails (it waits for that),
    which is the case a shared TaskGroup used to cancel mid-send.
    """

    def __init__(self, stop_event: asyncio.Event, *, events_failures: int):
        self.stop_event = stop_event
        self.events_failures = events_failures
        self.events_failed = asyncio.Event()
        self.events_receives = 0
        self.task_sent = False
        self.deleted: list[tuple[str, str]] = []

    async def receive_message(self, **kwargs):
        await asyncio.sleep(0.01)
        if kwargs["QueueUrl"] == "events-url":
            self.events_receives += 1
            if self.events_receives <= self.events_failures:
                self.events_failed.set()
                raise RuntimeError("AccessDenied")
            return {"Messages": []}
        if not self.task_sent:
            self.task_sent = True
            body = json.dumps({"task": TaskName.SWEEP_EMAIL_OUTBOX})
            return {"Messages": [{"Body": body, "ReceiptHandle": "task-receipt"}]}
        return {"Messages": []}

    async def delete_message(self, QueueUrl, ReceiptHandle):  # noqa: N803 (boto3 names)
        self.deleted.append((QueueUrl, ReceiptHandle))


async def test_a_failing_events_receive_does_not_cancel_the_task_loop(monkeypatch):
    stop = asyncio.Event()
    sqs = _FailingEventsSqs(stop, events_failures=1)
    finished: list[str] = []

    async def slow_task(**_kwargs):
        # In flight when the SES receive fails; must run to the end.
        await sqs.events_failed.wait()
        await asyncio.sleep(0.05)
        finished.append("done")

    async def stop_once_both_recovered():
        while not (sqs.deleted and sqs.events_receives > 1):
            await asyncio.sleep(0.01)
        stop.set()

    monkeypatch.setitem(TASK_REGISTRY, TaskName.SWEEP_EMAIL_OUTBOX, slow_task)
    monkeypatch.setattr(worker, "_SES_RECEIVE_BACKOFF_FIRST", 0.01)
    monkeypatch.setattr(worker.settings, "sqs_queue_url", "tasks-url")
    monkeypatch.setattr(worker.settings, "ses_events_queue_url", "events-url")
    monkeypatch.setattr(worker.aioboto3, "Session", lambda: _FakeSession(sqs))

    watcher = asyncio.create_task(stop_once_both_recovered())
    await asyncio.wait_for(worker.run(stop), timeout=5)
    await watcher

    assert finished == ["done"]
    assert sqs.deleted == [("tasks-url", "task-receipt")]
    assert sqs.events_receives > 1  # the SES loop carried on after the failure


async def test_a_persistent_events_failure_backs_off_to_a_cap(monkeypatch):
    stop = asyncio.Event()
    sqs = _FailingEventsSqs(stop, events_failures=6)
    waits: list[float] = []

    async def record_wait(_stop, seconds):
        waits.append(seconds)
        if len(waits) == 6:
            stop.set()

    monkeypatch.setattr(worker, "_sleep_unless_stopped", record_wait)

    await asyncio.wait_for(worker._poll_ses_events(sqs, "events-url", stop), timeout=5)

    assert waits == [5.0, 10.0, 20.0, 40.0, 60.0, 60.0]


async def test_the_back_off_ends_early_on_shutdown():
    stop = asyncio.Event()
    stop.set()
    await asyncio.wait_for(worker._sleep_unless_stopped(stop, 60), timeout=1)
