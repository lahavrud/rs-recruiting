"""Tests for the transactional() async context manager."""

from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import (
    _post_commit_hooks,
    _rollback_hooks,
    defer_after_commit,
    defer_on_rollback,
    transactional,
)
from rs_shared.models import User


@pytest.mark.asyncio
async def test_transactional_commits_on_success(session: AsyncSession):
    """Changes are committed when the body completes without error."""
    async with transactional(session):
        user = User(email="tx_commit@test.com", hashed_password="x", role="ADMIN")
        session.add(user)

    # Verify the row persists in a new query on the same session
    from sqlalchemy import select

    result = await session.execute(
        select(User).where(User.email == "tx_commit@test.com")  # pyright: ignore[reportArgumentType]
    )
    assert result.scalar_one_or_none() is not None


@pytest.mark.asyncio
async def test_transactional_rolls_back_on_exception(session: AsyncSession):
    """Changes are rolled back and the exception is re-raised on error."""
    with pytest.raises(ValueError, match="intentional"):
        async with transactional(session):
            user = User(email="tx_rollback@test.com", hashed_password="x", role="ADMIN")
            session.add(user)
            raise ValueError("intentional")

    from sqlalchemy import select

    result = await session.execute(
        select(User).where(User.email == "tx_rollback@test.com")  # pyright: ignore[reportArgumentType]
    )
    assert result.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_deferred_hook_runs_after_commit(session: AsyncSession):
    """defer_after_commit() hook is called after a successful commit."""
    calls = []

    async def side_effect() -> None:
        calls.append("called")

    async with transactional(session):
        defer_after_commit(side_effect)

    assert calls == ["called"]


@pytest.mark.asyncio
async def test_deferred_hook_not_called_on_rollback(session: AsyncSession):
    """defer_after_commit() hook is discarded when the transaction rolls back."""
    calls = []

    async def side_effect() -> None:
        calls.append("called")

    with pytest.raises(ValueError):
        async with transactional(session):
            defer_after_commit(side_effect)
            raise ValueError("forced rollback")

    assert calls == []


@pytest.mark.asyncio
async def test_defer_after_commit_raises_outside_transaction():
    """defer_after_commit() raises RuntimeError when called outside transactional().

    Reset the contextvar set by the autouse `_provide_post_commit_hooks_context`
    fixture so we test the production contract: outside any transactional block
    the hooks list is None and defer_after_commit() must raise.
    """
    token = _post_commit_hooks.set(None)
    try:
        with pytest.raises(RuntimeError, match="outside of transactional"):
            defer_after_commit(lambda: None)  # type: ignore[arg-type]
    finally:
        _post_commit_hooks.reset(token)


@pytest.mark.asyncio
async def test_multiple_deferred_hooks_all_run(session: AsyncSession):
    """All registered hooks are called in registration order."""
    calls: list[int] = []

    async def hook(n: int) -> None:
        calls.append(n)

    async with transactional(session):
        defer_after_commit(lambda: hook(1))
        defer_after_commit(lambda: hook(2))
        defer_after_commit(lambda: hook(3))

    assert calls == [1, 2, 3]


@pytest.mark.asyncio
async def test_rollback_hook_runs_when_the_body_raises(session: AsyncSession):
    """defer_on_rollback() undoes an outside side effect of a failed request,
    and the original error still reaches the caller."""
    calls: list[str] = []

    async def undo() -> None:
        calls.append("undone")

    with pytest.raises(ValueError, match="refused"):
        async with transactional(session):
            defer_on_rollback(undo)
            raise ValueError("refused")

    assert calls == ["undone"]


@pytest.mark.asyncio
async def test_rollback_hook_not_called_on_commit(session: AsyncSession):
    calls: list[str] = []

    async def undo() -> None:
        calls.append("undone")

    async with transactional(session):
        defer_on_rollback(undo)

    assert calls == []


@pytest.mark.asyncio
async def test_rollback_hook_runs_when_the_final_flush_fails():
    """A pending row that fails at the closing flush wrote nothing."""
    session = AsyncMock()
    session.flush.side_effect = RuntimeError("constraint")
    calls: list[str] = []

    async def undo() -> None:
        calls.append("undone")

    with pytest.raises(RuntimeError, match="constraint"):
        async with transactional(session):
            defer_on_rollback(undo)

    assert calls == ["undone"]
    session.rollback.assert_awaited_once()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_rollback_hook_skipped_when_the_commit_itself_fails():
    """A failed COMMIT may still have landed: the hook would then delete a
    file a committed row points at, so it is not run."""
    session = AsyncMock()
    session.commit.side_effect = RuntimeError("connection lost")
    calls: list[str] = []

    async def undo() -> None:
        calls.append("undone")

    with pytest.raises(RuntimeError, match="connection lost"):
        async with transactional(session):
            defer_on_rollback(undo)

    assert calls == []
    session.rollback.assert_awaited_once()


@pytest.mark.asyncio
async def test_a_failing_rollback_hook_neither_masks_the_error_nor_stops_the_rest(
    session: AsyncSession,
):
    calls: list[str] = []

    async def broken() -> None:
        raise OSError("storage down")

    async def undo() -> None:
        calls.append("undone")

    with pytest.raises(ValueError, match="refused"):
        async with transactional(session):
            defer_on_rollback(broken)
            defer_on_rollback(undo)
            raise ValueError("refused")

    assert calls == ["undone"]


@pytest.mark.asyncio
async def test_defer_on_rollback_raises_outside_transaction():
    """Like defer_after_commit(): an undo registered outside transactional()
    would never run, so it is refused."""
    token = _rollback_hooks.set(None)
    try:
        with pytest.raises(RuntimeError, match="outside of transactional"):
            defer_on_rollback(lambda: None)  # type: ignore[arg-type]
    finally:
        _rollback_hooks.reset(token)
