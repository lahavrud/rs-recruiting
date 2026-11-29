"""One aioboto3 Session per process.

Never create ``aioboto3.Session()`` per call or per request. Each new Session
builds its own botocore loader, credential resolver and parsed service models
(several MB of objects), and that memory is not handed back to the OS: on
2026-11-29 the API grew ~35 MB/min at idle, mostly from ``/health`` building
two Sessions per check, until the 512 MB task stalled and the site went down
(504s, "wrong password" on login). Locally, 120 storage+queue checks grew RSS
by ~55 MB with a Session per check and ~1 MB with one shared Session.

A Session is safe to share across coroutines: it only hands out clients, and
clients stay per use (``async with get_aws_session().client(...)``). Credential
refresh (the ECS task role) is handled inside the shared resolver.
"""

from functools import cache

import aioboto3


@cache
def get_aws_session() -> aioboto3.Session:
    """Return this process's shared aioboto3 Session (created on first use)."""
    return aioboto3.Session()
