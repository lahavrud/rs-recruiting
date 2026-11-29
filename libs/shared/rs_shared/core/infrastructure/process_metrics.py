"""Per-process memory telemetry: RSS, peak RSS and live asyncio tasks.

The web task runs the API and the Alloy sidecar in one 512 MB Fargate task
with no per-container limits, and ECS only reports memory for the task as a
whole. When the task filled up (2026-11-29 outage) nothing said which process
was growing. These gauges give each process its own series.

The numbers are emitted twice, on purpose:

- as OTel gauges (``process_memory_rss_bytes`` and friends in Mimir), for
  dashboards and alerts;
- as a ``process_memory`` log line every minute from a plain thread. Metrics
  leave the task through the Alloy sidecar, and the sidecar is exactly what
  stalls when the task runs out of memory. Stdout goes to CloudWatch through
  the awslogs driver, which does not depend on Alloy, and the thread keeps
  logging even if the event loop is stuck. So the trail survives the stall it
  exists to diagnose.

``process_asyncio_tasks`` is there because a leak of never-finishing tasks
(timed-out AWS calls cancelled mid credential fetch) was reproduced locally
during that incident: a count that only ever rises points straight at it.
"""

from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Iterable

from opentelemetry.metrics import CallbackOptions, Meter, Observation

logger = logging.getLogger(__name__)

PROC_STATUS_PATH = "/proc/self/status"
LOG_INTERVAL_SECONDS = 60.0
_BYTES_PER_MB = 1024 * 1024

_loop: asyncio.AbstractEventLoop | None = None
_log_thread: threading.Thread | None = None
_log_stop = threading.Event()


def read_memory(path: str = PROC_STATUS_PATH) -> tuple[int, int] | None:
    """Return ``(rss_bytes, peak_rss_bytes)`` for this process.

    Reads ``VmRSS`` and ``VmHWM`` (the RSS high-water mark) from
    ``/proc/self/status``. Returns None where that file doesn't exist (macOS
    dev machines) or has no ``VmRSS`` line, so callers just skip the sample.
    """
    try:
        with open(path, encoding="ascii") as status:
            text = status.read()
    except OSError:
        return None

    values: dict[str, int] = {}
    for line in text.splitlines():
        key, _, rest = line.partition(":")
        if key in ("VmRSS", "VmHWM"):
            fields = rest.split()
            if fields and fields[0].isdigit():
                values[key] = int(fields[0]) * 1024  # reported in kB
    if "VmRSS" not in values:
        return None
    return values["VmRSS"], values.get("VmHWM", values["VmRSS"])


def track_event_loop(loop: asyncio.AbstractEventLoop | None) -> None:
    """Remember the main event loop so its tasks can be counted (None forgets)."""
    global _loop
    _loop = loop


def count_asyncio_tasks() -> int | None:
    """Number of not-yet-finished tasks on the tracked loop, or None.

    Called from the metrics-export thread and the log thread, not the loop's
    own thread. ``asyncio.all_tasks`` copes with the task set changing under
    it by retrying; if it still gives up, the sample is skipped.
    """
    loop = _loop
    if loop is None or loop.is_closed():
        return None
    try:
        return len(asyncio.all_tasks(loop))
    except RuntimeError:
        return None


def register_process_metrics(meter: Meter) -> None:
    """Register the RSS, peak RSS and asyncio task-count gauges on ``meter``."""

    def _rss(_options: CallbackOptions) -> Iterable[Observation]:
        memory = read_memory()
        return [Observation(memory[0])] if memory else []

    def _peak_rss(_options: CallbackOptions) -> Iterable[Observation]:
        memory = read_memory()
        return [Observation(memory[1])] if memory else []

    def _tasks(_options: CallbackOptions) -> Iterable[Observation]:
        tasks = count_asyncio_tasks()
        return [] if tasks is None else [Observation(tasks)]

    meter.create_observable_gauge(
        "process.memory.rss",
        callbacks=[_rss],
        unit="By",
        description="Resident set size of this process (VmRSS).",
    )
    meter.create_observable_gauge(
        "process.memory.peak_rss",
        callbacks=[_peak_rss],
        unit="By",
        description="Highest resident set size since the process started (VmHWM).",
    )
    meter.create_observable_gauge(
        "process.asyncio.tasks",
        callbacks=[_tasks],
        unit="{task}",
        description="Unfinished asyncio tasks on the process's main event loop.",
    )


def log_memory_snapshot() -> None:
    """Log one ``process_memory`` line; does nothing where RSS is unreadable."""
    memory = read_memory()
    if memory is None:
        return
    rss, peak = memory
    logger.info(
        "process_memory",
        extra={
            "rss_mb": round(rss / _BYTES_PER_MB, 1),
            "peak_rss_mb": round(peak / _BYTES_PER_MB, 1),
            "asyncio_tasks": count_asyncio_tasks(),
        },
    )


def start_memory_log(interval: float = LOG_INTERVAL_SECONDS) -> None:
    """Start the once-a-minute ``process_memory`` logger thread (idempotent).

    A daemon thread rather than an asyncio task, so it keeps reporting while
    the event loop is blocked or starved.
    """
    global _log_thread
    if _log_thread is not None and _log_thread.is_alive():
        return
    _log_stop.clear()

    def _run() -> None:
        log_memory_snapshot()
        while not _log_stop.wait(interval):
            log_memory_snapshot()

    _log_thread = threading.Thread(target=_run, name="process-memory-log", daemon=True)
    _log_thread.start()


def stop_memory_log(timeout: float = 1.0) -> None:
    """Stop the logger thread (shutdown and tests)."""
    global _log_thread
    _log_stop.set()
    if _log_thread is not None:
        _log_thread.join(timeout)
    _log_thread = None
