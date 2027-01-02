"""Async transaction context manager for FastAPI + SQLAlchemy write endpoints."""

import contextvars
import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession

_logger = logging.getLogger(__name__)

_post_commit_hooks: contextvars.ContextVar[
    list[Callable[[], Awaitable[object]]] | None
] = contextvars.ContextVar("_post_commit_hooks", default=None)
_rollback_hooks: contextvars.ContextVar[
    list[Callable[[], Awaitable[object]]] | None
] = contextvars.ContextVar("_rollback_hooks", default=None)
# Sessions with a transactional() block open in this context (see the guard).
_open_sessions: contextvars.ContextVar[tuple[AsyncSession, ...]] = (
    contextvars.ContextVar("_open_sessions", default=())
)


def defer_after_commit(fn: Callable[[], Awaitable[object]]) -> None:
    """Register an async callable to run after the current transaction commits.

    Must be called from within a `transactional()` block.  If the transaction
    rolls back, registered functions are discarded and never called.

    Raises RuntimeError when called outside of a transactional() context.
    """
    hooks = _post_commit_hooks.get()
    if hooks is None:
        raise RuntimeError("defer_after_commit() called outside of transactional()")
    hooks.append(fn)


def defer_on_rollback(fn: Callable[[], Awaitable[object]]) -> None:
    """Register an async callable to run if the current transaction rolls back.

    For undoing a side effect outside the database that only a committed row
    makes sense of, e.g. deleting a file uploaded for a row that never lands.
    Must be called from within a `transactional()` block; on commit the
    callables are discarded.

    They run only when the body (or the final flush) raised, i.e. when nothing
    was committed for certain. A failure of the COMMIT itself leaves the outcome
    unknown, so they are skipped there (with a warning): a stray file is
    preferable to a committed row that points at a deleted one. That also
    covers a body that swallows a DB error without a savepoint and leaves
    nothing to flush: the error then surfaces at the COMMIT and the hooks are
    skipped although nothing committed (an orphan, never a dangling row).

    Safe only because ``transactional()`` refuses to nest on one session: an
    inner block's commit would commit the outer block's writes too, and the
    outer block's hooks would then delete files committed rows point at.

    Raises RuntimeError when called outside of a transactional() context.
    """
    hooks = _rollback_hooks.get()
    if hooks is None:
        raise RuntimeError("defer_on_rollback() called outside of transactional()")
    hooks.append(fn)


async def _run_hooks(hooks: list[Callable[[], Awaitable[object]]], what: str) -> None:
    for hook in hooks:
        try:
            await hook()
        except Exception:
            _logger.exception("%s hook failed", what)


@asynccontextmanager
async def transactional(session: AsyncSession) -> AsyncGenerator[None, None]:
    """Commit on success; rollback and re-raise on any exception.

    Isolation level: PostgreSQL default READ COMMITTED.  This is sufficient
    for the current write patterns (single-row approvals, status updates) where
    each row is owned by one writer at a time.  If a future flow needs
    SERIALIZABLE (e.g. check-then-act on aggregate counts), add an opt-in
    ``isolation`` arg here and set it via
    ``await session.execute(text("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE"))``
    before the first DML statement.

    Side effects registered via defer_after_commit() run after the commit
    succeeds and are discarded on rollback; those registered via
    defer_on_rollback() run after a rollback and are discarded on commit.
    Hook failures are logged but never propagate back to the caller or
    corrupt the HTTP response.

    Usage in API endpoints::

        try:
            async with transactional(session):
                result = await some_service(...)
        except DomainError as e:
            raise service_exception_to_http(e) from e

    The context manager owns the commit/rollback; the endpoint's except
    block only needs to handle HTTP mapping of domain exceptions.

    Never nest it on the same session (RuntimeError): the inner commit would
    commit the outer block's work, breaking its rollback and its hooks. A block
    on another session (e.g. an own-session audit write) is fine.
    """
    open_sessions = _open_sessions.get()
    if any(open_session is session for open_session in open_sessions):
        raise RuntimeError("transactional() nested on the same session")
    hooks: list[Callable[[], Awaitable[object]]] = []
    undo_hooks: list[Callable[[], Awaitable[object]]] = []
    token = _post_commit_hooks.set(hooks)
    undo_token = _rollback_hooks.set(undo_hooks)
    open_token = _open_sessions.set((*open_sessions, session))
    try:
        try:
            yield
            # Flushed apart from the COMMIT so a failure here is known to have
            # written nothing (see ``defer_on_rollback``).
            await session.flush()
        except Exception:
            try:
                await session.rollback()
            finally:
                await _run_hooks(undo_hooks, "rollback")
            raise
        try:
            await session.commit()
        except Exception:
            if undo_hooks:
                # Counts only: the hooks' keys can carry a user id.
                _logger.warning(
                    "rollback hooks skipped after a failed COMMIT",
                    extra={"skipped_hooks": len(undo_hooks)},
                )
            await session.rollback()
            raise
    finally:
        _post_commit_hooks.reset(token)
        _rollback_hooks.reset(undo_token)
        _open_sessions.reset(open_token)

    await _run_hooks(hooks, "post-commit")
