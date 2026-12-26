from datetime import datetime, timedelta, timezone

import pytest

from rs_shared.core.utils import as_utc, mask_email


@pytest.mark.parametrize(
    "input,expected",
    [
        ("john.doe@example.com", "jo***@example.com"),
        ("ab@example.com", "ab***@example.com"),
        ("a@example.com", "a***@example.com"),
        ("", "***"),
        ("notanemail", "***"),
    ],
)
def test_mask_email_single(input, expected):
    assert mask_email(input) == expected


def test_mask_email_list():
    result = mask_email(["alice@example.com", "bob@example.com"])
    assert result == "al***@example.com, bo***@example.com"


def test_mask_email_empty_list():
    assert mask_email([]) == ""


def test_as_utc_reads_naive_as_utc():
    naive = datetime(2026, 12, 26, 8, 0)
    assert as_utc(naive) == datetime(2026, 12, 26, 8, 0, tzinfo=timezone.utc)


def test_as_utc_keeps_an_aware_value():
    israel = timezone(timedelta(hours=2))
    aware = datetime(2026, 12, 26, 10, 0, tzinfo=israel)
    assert as_utc(aware) is aware
