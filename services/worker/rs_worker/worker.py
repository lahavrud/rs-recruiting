"""SQS worker — polls the task queue and dispatches to registered task functions.

Entry point:
    python -m rs_worker.worker

Message format (JSON):
    {"task": "<registry_key>", ...kwargs}

A second loop polls the SES events queue (``SES_EVENTS_QUEUE_URL``) when it is
set: SES bounce and complaint events, in SES's own JSON, handled by
``core/ses_events.py``. They never go through the task dispatcher, which would
fail every one of them (no ``"task"`` key) and loop it into the DLQ.

The worker handles SIGTERM gracefully: it finishes the current batch then exits.
Visibility timeout matches the maximum task duration (300 s) so a task that is
still running when its visibility expires gets redelivered to the DLQ rather
than running twice.
"""

import asyncio
import json
import logging
import signal
import sys

import aioboto3
from opentelemetry import trace as otel_trace
from pythonjsonlogger import json as jsonlogger

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.process_metrics import (
    start_memory_log,
    stop_memory_log,
    track_event_loop,
)
from rs_shared.core.infrastructure.request_context import RequestIdFilter
from rs_shared.core.infrastructure.telemetry import (
    configure_telemetry,
    shutdown_telemetry,
)
from rs_shared.core.ses_events import handle_ses_event_message
from rs_shared.core.task_contract import TaskName, decode_message
from rs_shared.core.tasks import TASK_REGISTRY

logger = logging.getLogger(__name__)

_VISIBILITY_TIMEOUT = 300  # seconds — must match job_timeout in infra config
_LONG_POLL_SECONDS = 20
_MAX_MESSAGES = 10
# An SES event is one small insert; a minute is ample before SQS redelivers it.
_SES_EVENTS_VISIBILITY_TIMEOUT = 60
# Back-off after a failed receive on the SES events queue: 5 s, doubling to 60 s.
_SES_RECEIVE_BACKOFF_FIRST = 5.0
_SES_RECEIVE_BACKOFF_MAX = 60.0

# Tasks that hit the email provider, and so must be paced by
# settings.email_send_delay_seconds. Missing SEND_OUTBOX_EMAIL would leave the
# provider's rate limit unguarded on 100% of email — including the bursts from
# a job close (one row per application) and from a sweeper pass (up to 100
# re-enqueued rows). Any new task that calls the provider belongs here too.
_EMAIL_TASKS = frozenset({TaskName.SEND_OUTBOX_EMAIL})


_tracer = otel_trace.get_tracer("rs_worker.worker")


class UnknownTaskError(Exception):
    """The message names a task this worker image has no handler for.

    Never acked. The usual cause is a rolling deploy: web rolls before worker,
    so a new producer can enqueue a task name the old worker image predates.
    Leaving the message on the queue lets the new worker pick it up after the
    visibility timeout; if no worker ever learns the task (a typo, a removed
    task), SQS moves it to the DLQ after maxReceiveCount, where it alerts —
    instead of being silently deleted (#1078).
    """


def _configure_logging() -> None:
    handler = logging.StreamHandler()
    formatter = jsonlogger.JsonFormatter(
        fmt="%(asctime)s %(levelname)s %(name)s %(otelTraceID)s %(otelSpanID)s %(message)s",  # noqa: E501
        datefmt="%Y-%m-%dT%H:%M:%S",
    )
    handler.setFormatter(formatter)
    handler.addFilter(RequestIdFilter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(logging.INFO)


async def _process_message(raw_body: str) -> str:
    body = json.loads(raw_body)
    task_name, kwargs = decode_message(body)

    fn = TASK_REGISTRY.get(task_name)
    if fn is None:
        raise UnknownTaskError(task_name)

    with _tracer.start_as_current_span(
        f"worker.task.{task_name}",
        attributes={"worker.task_name": task_name},
    ) as span:
        logger.info("task_start", extra={"task": task_name})
        try:
            await fn(**kwargs)
            logger.info("task_done", extra={"task": task_name})
        except Exception as exc:
            span.record_exception(exc)
            span.set_status(otel_trace.StatusCode.ERROR, str(exc))
            raise
    return task_name


async def _process_ses_event(raw_body: str) -> None:
    with _tracer.start_as_current_span("worker.ses_event") as span:
        try:
            added = await handle_ses_event_message(raw_body)
            logger.info("ses_event_done", extra={"suppressed": added})
        except Exception as exc:
            span.record_exception(exc)
            span.set_status(otel_trace.StatusCode.ERROR, str(exc))
            raise


async def _poll_ses_events(sqs, queue_url: str, stop_event: asyncio.Event) -> None:
    """Consume SES bounce/complaint events until ``stop_event`` is set.

    Delete on success only, like the task loop: a failed or unreadable event is
    redelivered and lands in the events DLQ, never silently dropped.

    This loop never raises. It shares a TaskGroup with the task loop, so an
    error escaping here would cancel a task mid-send (its outbox row left in
    SENDING, which is never resent) or, if it persists (AccessDenied, a deleted
    queue), crash-loop the whole worker over an auxiliary queue. A failed
    receive is logged and retried after a bounded back-off instead.
    """
    backoff = _SES_RECEIVE_BACKOFF_FIRST
    while not stop_event.is_set():
        try:
            resp = await sqs.receive_message(
                QueueUrl=queue_url,
                MaxNumberOfMessages=_MAX_MESSAGES,
                WaitTimeSeconds=_LONG_POLL_SECONDS,
                VisibilityTimeout=_SES_EVENTS_VISIBILITY_TIMEOUT,
            )
        except Exception:
            logger.exception("ses_events_receive_failed", extra={"retry_in": backoff})
            await _sleep_unless_stopped(stop_event, backoff)
            backoff = min(backoff * 2, _SES_RECEIVE_BACKOFF_MAX)
            continue
        backoff = _SES_RECEIVE_BACKOFF_FIRST
        for msg in resp.get("Messages", []):
            receipt = msg["ReceiptHandle"]
            try:
                await _process_ses_event(msg["Body"])
                await sqs.delete_message(QueueUrl=queue_url, ReceiptHandle=receipt)
            except Exception:
                logger.exception(
                    "ses_event_failed", extra={"receipt_prefix": receipt[:20]}
                )


async def _sleep_unless_stopped(stop_event: asyncio.Event, seconds: float) -> None:
    """Wait ``seconds``, or less if shutdown starts meanwhile."""
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=seconds)
    except TimeoutError:
        pass


async def run(stop_event: asyncio.Event) -> None:
    if not settings.sqs_queue_url:
        logger.error("SQS_QUEUE_URL is not configured — worker cannot start")
        sys.exit(1)

    logger.info("worker_starting", extra={"queue": settings.sqs_queue_url})

    session = aioboto3.Session()
    async with session.client(
        "sqs",
        region_name=settings.aws_region,
        endpoint_url=settings.sqs_endpoint_url,
    ) as sqs:
        # A TaskGroup, so a task-loop crash cancels the SES loop and the
        # process exits for ECS to restart, as it always did. The SES loop
        # catches its own errors (see _poll_ses_events), so it never cancels
        # the task loop.
        async with asyncio.TaskGroup() as loops:
            loops.create_task(_poll_tasks(sqs, stop_event))
            if settings.ses_events_queue_url:
                loops.create_task(
                    _poll_ses_events(sqs, settings.ses_events_queue_url, stop_event)
                )
            else:
                logger.info("ses_events_queue_not_configured")

    logger.info("worker_stopped")


async def _poll_tasks(sqs, stop_event: asyncio.Event) -> None:
    """Consume the task queue until ``stop_event`` is set."""
    while not stop_event.is_set():
        resp = await sqs.receive_message(
            QueueUrl=settings.sqs_queue_url,
            MaxNumberOfMessages=_MAX_MESSAGES,
            WaitTimeSeconds=_LONG_POLL_SECONDS,
            VisibilityTimeout=_VISIBILITY_TIMEOUT,
        )
        for msg in resp.get("Messages", []):
            receipt = msg["ReceiptHandle"]
            try:
                task_name = await _process_message(msg["Body"])
                await sqs.delete_message(
                    QueueUrl=settings.sqs_queue_url,
                    ReceiptHandle=receipt,
                )
                delay = settings.email_send_delay_seconds
                if task_name in _EMAIL_TASKS and delay > 0:
                    await asyncio.sleep(delay)
            except UnknownTaskError as exc:
                # Expected mid-deploy, so no traceback. Not deleted: see
                # UnknownTaskError.
                logger.warning(
                    "unknown_task_left_for_redelivery",
                    extra={"task": str(exc), "receipt_prefix": receipt[:20]},
                )
            except Exception:
                logger.exception(
                    "task_failed",
                    extra={"receipt_prefix": receipt[:20]},
                )
                # Do NOT delete — SQS redelivers after visibility timeout.
                # The DLQ captures messages that exceed max receive count.


def main() -> None:
    _configure_logging()
    configure_telemetry("rs-recruiting-worker")

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    stop_event = asyncio.Event()

    def _handle_sigterm(*_) -> None:
        logger.info("worker_shutting_down")
        loop.call_soon_threadsafe(stop_event.set)

    signal.signal(signal.SIGTERM, _handle_sigterm)
    signal.signal(signal.SIGINT, _handle_sigterm)

    track_event_loop(loop)
    start_memory_log()
    try:
        loop.run_until_complete(run(stop_event))
    finally:
        stop_memory_log()
        shutdown_telemetry()
        loop.close()


if __name__ == "__main__":
    main()
