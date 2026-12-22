"""``_timeline`` in scripts/seed_mock_data.py: seeded dates are never in the future."""

import importlib.util
from datetime import timedelta
from pathlib import Path

import pytest

_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "seed_mock_data.py"
_spec = importlib.util.spec_from_file_location("seed_mock_data", _SCRIPT)
assert _spec and _spec.loader
seed = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(seed)


@pytest.mark.parametrize("status", list(seed.ApplicationStatus))
def test_timeline_is_ordered_and_not_in_the_future(status):
    for i in range(50):
        for offset in range(2):
            t = seed._timeline(i, offset, status)
            stamps = [
                t.registered_at,
                t.applied_at,
                t.updated_at,
                *(e[0] for e in t.events),
            ]
            where = f"i={i} offset={offset} status={status.value}"

            assert all(s <= seed.NOW for s in stamps), where
            assert max(stamps) <= seed.NOW - timedelta(hours=2 + i), where
            assert t.registered_at <= t.applied_at - timedelta(days=1), where
            assert all(t.applied_at <= e[0] for e in t.events), where
            assert t.applied_at <= t.updated_at, where


def test_timeline_keeps_recent_applications_recent():
    t = seed._timeline(49, 1, seed.ApplicationStatus.PENDING_ADMIN_REVIEW)
    assert seed.NOW - t.updated_at < timedelta(days=3)
