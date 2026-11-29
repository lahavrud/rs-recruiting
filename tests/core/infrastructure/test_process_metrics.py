"""Per-process memory telemetry (core/infrastructure/process_metrics.py)."""

import asyncio
import logging
import threading

import pytest
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import InMemoryMetricReader

from rs_shared.core.infrastructure import process_metrics

_STATUS = """Name:\tpython
VmPeak:\t  400000 kB
VmHWM:\t  204800 kB
VmRSS:\t  102400 kB
Threads:\t4
"""


@pytest.fixture(autouse=True)
def _reset_module_state():
    process_metrics.stop_memory_log()
    process_metrics.track_event_loop(None)
    yield
    process_metrics.stop_memory_log()
    process_metrics.track_event_loop(None)


def _status_file(tmp_path, text=_STATUS):
    path = tmp_path / "status"
    path.write_text(text, encoding="ascii")
    return str(path)


def test_read_memory_parses_rss_and_peak_in_bytes(tmp_path):
    assert process_metrics.read_memory(_status_file(tmp_path)) == (
        102400 * 1024,
        204800 * 1024,
    )


def test_read_memory_falls_back_to_rss_when_peak_is_missing(tmp_path):
    path = _status_file(tmp_path, "VmRSS:\t  2048 kB\n")
    assert process_metrics.read_memory(path) == (2048 * 1024, 2048 * 1024)


def test_read_memory_is_none_without_rss(tmp_path):
    assert process_metrics.read_memory(_status_file(tmp_path, "Name:\tx\n")) is None


def test_read_memory_is_none_when_the_file_is_missing(tmp_path):
    assert process_metrics.read_memory(str(tmp_path / "nope")) is None


def test_task_count_is_none_until_a_loop_is_tracked():
    assert process_metrics.count_asyncio_tasks() is None


def test_task_count_is_none_for_a_closed_loop():
    loop = asyncio.new_event_loop()
    loop.close()
    process_metrics.track_event_loop(loop)
    assert process_metrics.count_asyncio_tasks() is None


async def test_task_count_includes_unfinished_tasks():
    process_metrics.track_event_loop(asyncio.get_running_loop())
    before = process_metrics.count_asyncio_tasks()
    assert before is not None

    blocker = asyncio.Event()
    tasks = [asyncio.create_task(blocker.wait()) for _ in range(3)]
    await asyncio.sleep(0)
    assert process_metrics.count_asyncio_tasks() == before + 3

    blocker.set()
    await asyncio.gather(*tasks)
    assert process_metrics.count_asyncio_tasks() == before


def _gauge_values(reader: InMemoryMetricReader) -> dict[str, float]:
    data = reader.get_metrics_data()
    if data is None:  # the SDK returns None when no instrument produced a point
        return {}
    return {
        metric.name: metric.data.data_points[0].value
        for resource_metrics in data.resource_metrics
        for scope_metrics in resource_metrics.scope_metrics
        for metric in scope_metrics.metrics
        if metric.data.data_points
    }


def test_gauges_report_rss_peak_and_tasks(monkeypatch):
    monkeypatch.setattr(process_metrics, "read_memory", lambda: (1000, 2000))
    monkeypatch.setattr(process_metrics, "count_asyncio_tasks", lambda: 7)
    reader = InMemoryMetricReader()
    provider = MeterProvider(metric_readers=[reader])

    process_metrics.register_process_metrics(provider.get_meter("test"))

    assert _gauge_values(reader) == {
        "process.memory.rss": 1000,
        "process.memory.peak_rss": 2000,
        "process.asyncio.tasks": 7,
    }


def test_gauges_skip_samples_they_cannot_read(monkeypatch):
    monkeypatch.setattr(process_metrics, "read_memory", lambda: None)
    monkeypatch.setattr(process_metrics, "count_asyncio_tasks", lambda: None)
    reader = InMemoryMetricReader()
    provider = MeterProvider(metric_readers=[reader])

    process_metrics.register_process_metrics(provider.get_meter("test"))

    assert _gauge_values(reader) == {}


def test_snapshot_logs_memory_in_mb_and_task_count(monkeypatch, caplog):
    mb = 1024 * 1024
    monkeypatch.setattr(process_metrics, "read_memory", lambda: (300 * mb, 412 * mb))
    monkeypatch.setattr(process_metrics, "count_asyncio_tasks", lambda: 12)

    with caplog.at_level(logging.INFO, logger=process_metrics.__name__):
        process_metrics.log_memory_snapshot()

    [record] = [r for r in caplog.records if r.getMessage() == "process_memory"]
    assert record.rss_mb == 300.0
    assert record.peak_rss_mb == 412.0
    assert record.asyncio_tasks == 12


def test_snapshot_logs_nothing_when_rss_is_unreadable(monkeypatch, caplog):
    monkeypatch.setattr(process_metrics, "read_memory", lambda: None)

    with caplog.at_level(logging.INFO, logger=process_metrics.__name__):
        process_metrics.log_memory_snapshot()

    assert not [r for r in caplog.records if r.getMessage() == "process_memory"]


def test_memory_log_thread_logs_repeatedly_and_starts_once(monkeypatch):
    logged = threading.Semaphore(0)
    monkeypatch.setattr(process_metrics, "log_memory_snapshot", logged.release)

    process_metrics.start_memory_log(interval=0.01)
    process_metrics.start_memory_log(interval=0.01)  # no second thread
    assert sum(t.name == "process-memory-log" for t in threading.enumerate()) == 1

    assert logged.acquire(timeout=2)
    assert logged.acquire(timeout=2)


def test_stop_memory_log_ends_the_thread(monkeypatch):
    monkeypatch.setattr(process_metrics, "log_memory_snapshot", lambda: None)
    process_metrics.start_memory_log(interval=0.01)

    process_metrics.stop_memory_log()

    assert not any(t.name == "process-memory-log" for t in threading.enumerate())
