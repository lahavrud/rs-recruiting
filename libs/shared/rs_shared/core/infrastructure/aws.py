"""One aioboto3 Session per process.

Never create ``aioboto3.Session()`` per call or per request. Each new Session
builds its own botocore loader, credential resolver and parsed service models
(several MB of objects), and much of that memory is not handed back to the OS.
``/health`` built two Sessions per check: reproduced locally over HTTPS, 120
storage+queue checks grew RSS by ~55 MB that way and by ~1.3 MB with one
shared Session. That inflated footprint helped push the 512 MB web task into
the stall of 2026-11-29 (504s, "wrong password" on login).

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
