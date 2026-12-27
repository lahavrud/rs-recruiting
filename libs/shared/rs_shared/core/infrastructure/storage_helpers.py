"""Shared helpers for best-effort storage cleanup in service functions."""

from __future__ import annotations

from logging import Logger

from rs_shared.core.services.storage import StorageProvider


async def delete_file_best_effort(
    storage: StorageProvider,
    key: str,
    logger: Logger,
    context: str = "",
) -> None:
    """Delete a storage file, swallowing and logging any failure.

    Best-effort cleanup: callers use this when a storage delete is a
    secondary side effect (e.g. removing a stale file after a DB write
    already succeeded) and a storage outage must never block or fail the
    primary operation. Never re-raises.
    """
    try:
        deleted = await storage.delete_file(key)
    except Exception:
        if context:
            logger.exception("Failed to delete storage file %s: %s", key, context)
        else:
            logger.exception("Failed to delete storage file %s", key)
        return
    if deleted is False:
        # S3 answers a refused delete (e.g. a missing IAM permission) with
        # False, not an exception: the file stays, so say so.
        logger.warning(
            "Storage delete returned False for %s, the file may remain "
            "(check IAM permissions)%s",
            key,
            f": {context}" if context else "",
        )
