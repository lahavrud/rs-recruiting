"""Shared aioboto3 Session (core/infrastructure/aws.py)."""

import aioboto3

from rs_shared.core.infrastructure.aws import get_aws_session


def test_returns_an_aioboto3_session():
    assert isinstance(get_aws_session(), aioboto3.Session)


def test_returns_the_same_session_every_time():
    assert get_aws_session() is get_aws_session()
