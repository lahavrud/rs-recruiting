"""Unit tests for the company-registration service.

Carved out of `test_auth.py` to mirror the `auth.py` → `auth_register.py`
service-layer split.
"""

import base64
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import UserRole
from rs_shared.schemas import CompanyProfileCreate, UserCreate
from rs_shared.services.auth.registration import (
    CompanyRegistrationData,
    register_company_user,
)
from rs_shared.services.exceptions import EmailAlreadyExistsError
from tests.conftest import FAKE_LOGO
from tests.conftest import FAKE_SIG_B64 as FAKE_SIGNATURE_B64

FAKE_LOGO_NAME = "logo.png"
FAKE_LOGO_TYPE = "image/png"


def _make_user_create(email: str = "company@example.com") -> UserCreate:
    return UserCreate(
        email=email,
        password="SecurePass1!",
        company_profile=CompanyProfileCreate(
            name="Test Company",
            company_id="123456789",
            address="רח׳ הדוגמה 1, תל אביב",
            contact_first_name="ישראל",
            contact_last_name="ישראלי",
            contact_mobile_phone="0501234567",
        ),
    )


@pytest.mark.asyncio
async def test_register_company_user_full_data(session: AsyncSession):
    """Test successful company user registration with all fields."""
    from sqlalchemy import select

    from rs_shared.core.infrastructure.security import is_password_valid
    from rs_shared.models import CompanyProfile, User

    user_data = _make_user_create()
    result = await register_company_user(
        user_data,
        session,
        FAKE_LOGO,
        FAKE_LOGO_NAME,
        CompanyRegistrationData(
            logo_content_type=FAKE_LOGO_TYPE, agreement_signature=FAKE_SIGNATURE_B64
        ),
    )
    await session.commit()

    assert result.user.email == "company@example.com"
    assert result.user.role == UserRole.COMPANY
    assert result.user.is_active is False
    assert result.company_profile.name == "Test Company"
    assert result.company_profile.company_id == "123456789"
    assert result.company_profile.contact_first_name == "ישראל"
    assert result.company_profile.contact_last_name == "ישראלי"
    assert result.company_profile.contact_mobile_phone == "0501234567"
    assert result.company_profile.logo_url is not None

    db_result = await session.execute(
        select(User).where(User.email == "company@example.com")  # pyright: ignore[reportArgumentType]
    )
    db_user = db_result.scalar_one()
    assert is_password_valid("SecurePass1!", db_user.hashed_password)

    db_profile_result = await session.execute(
        select(CompanyProfile).where(CompanyProfile.user_id == db_user.id)  # pyright: ignore[reportArgumentType]
    )
    db_profile = db_profile_result.scalar_one()
    assert db_profile.name == "Test Company"
    assert db_profile.company_id == "123456789"


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
@patch("rs_shared.services.auth.registration.get_all_admin_emails")
async def test_register_company_emails_admins_a_link_to_the_pending_tab(
    mock_get_admin_emails: AsyncMock,
    mock_queue_email: AsyncMock,
    session: AsyncSession,
):
    """The admin email opens the pending companies, not the active tab.

    The redirect is percent-encoded so ``?view=pending`` stays part of it
    instead of becoming a query parameter of ``/login``.
    """
    from rs_shared.core.infrastructure.config import settings

    mock_get_admin_emails.return_value = ["admin@test.com"]

    await register_company_user(
        _make_user_create(),
        session,
        FAKE_LOGO,
        FAKE_LOGO_NAME,
        CompanyRegistrationData(
            logo_content_type=FAKE_LOGO_TYPE, agreement_signature=FAKE_SIGNATURE_B64
        ),
    )

    mock_queue_email.assert_called_once()
    kwargs = mock_queue_email.call_args.kwargs
    url = (
        f"{settings.frontend_base_url}/login"
        "?redirect=%2Fadmin%2Fcompanies%3Fview%3Dpending"
    )
    assert f'href="{url}"' in kwargs["html_body"]
    assert f"\n{url}" in kwargs["body"]


@pytest.mark.asyncio
async def test_register_company_user_duplicate_email(session: AsyncSession):
    """Test registration fails when email already exists."""
    user_data = _make_user_create("duplicate@example.com")

    await register_company_user(
        user_data,
        session,
        FAKE_LOGO,
        FAKE_LOGO_NAME,
        CompanyRegistrationData(agreement_signature=FAKE_SIGNATURE_B64),
    )
    await session.commit()

    with pytest.raises(EmailAlreadyExistsError) as exc_info:
        await register_company_user(
            user_data,
            session,
            FAKE_LOGO,
            FAKE_LOGO_NAME,
            CompanyRegistrationData(agreement_signature=FAKE_SIGNATURE_B64),
        )
    assert "duplicate@example.com" in str(exc_info.value)


@pytest.mark.asyncio
async def test_register_logo_type_rejected(session: AsyncSession):
    """Test registration fails for non-image logo content-type."""
    user_data = _make_user_create("typeerr@example.com")
    with pytest.raises(ValueError, match="image"):
        await register_company_user(
            user_data,
            session,
            b"pdf-bytes",
            "doc.pdf",
            CompanyRegistrationData(logo_content_type="application/pdf"),
        )


@pytest.mark.asyncio
async def test_register_logo_too_large(session: AsyncSession):
    """Test registration fails when logo exceeds 5 MB."""
    user_data = _make_user_create("toolarge@example.com")
    big_logo = b"x" * (5 * 1024 * 1024 + 1)
    with pytest.raises(ValueError, match="5 MB"):
        await register_company_user(
            user_data,
            session,
            big_logo,
            "logo.png",
            CompanyRegistrationData(logo_content_type="image/png"),
        )


@pytest.mark.asyncio
async def test_register_logo_forged_magic_bytes_rejected(session: AsyncSession):
    """Test registration fails when logo bytes don't match declared MIME type."""
    user_data = _make_user_create("forged@example.com")
    exe_bytes = b"MZ" + b"\x00" * 100  # Windows PE header declared as PNG
    with pytest.raises(ValueError, match="content does not match"):
        await register_company_user(
            user_data,
            session,
            exe_bytes,
            "logo.png",
            CompanyRegistrationData(logo_content_type="image/png"),
        )


@pytest.mark.asyncio
async def test_register_signature_invalid_png_rejected(session: AsyncSession):
    """Test registration fails when signature bytes are not a valid PNG."""
    user_data = _make_user_create("badsig@example.com")
    not_a_png = base64.b64encode(b"not-a-png-just-text").decode()
    with pytest.raises(ValueError, match="PNG"):
        await register_company_user(
            user_data,
            session,
            FAKE_LOGO,
            FAKE_LOGO_NAME,
            CompanyRegistrationData(
                logo_content_type=FAKE_LOGO_TYPE, agreement_signature=not_a_png
            ),
        )


@pytest.mark.asyncio
async def test_registration_failing_after_the_uploads_removes_both_files(tmp_path):
    """Anything that fails after the logo and signature are stored (here the
    invite check that follows in the same transaction) rolls the registration
    back, and both files go with it."""
    from rs_shared.core.infrastructure.transactions import transactional
    from rs_shared.core.services.storage_local import LocalStorageProvider
    from tests.conftest import TestSessionLocal

    storage = LocalStorageProvider(storage_path=str(tmp_path))
    with (
        patch(
            "rs_shared.services.auth.registration.get_storage_provider",
            return_value=storage,
        ),
        pytest.raises(RuntimeError, match="invite already used"),
    ):
        async with TestSessionLocal() as s, transactional(s):
            await register_company_user(
                _make_user_create("rolled.back@example.com"),
                s,
                FAKE_LOGO,
                FAKE_LOGO_NAME,
                CompanyRegistrationData(
                    logo_content_type=FAKE_LOGO_TYPE,
                    agreement_signature=FAKE_SIGNATURE_B64,
                ),
            )
            assert list((tmp_path / "logos").iterdir())
            assert list((tmp_path / "signatures").iterdir())
            raise RuntimeError("invite already used")

    assert list((tmp_path / "logos").iterdir()) == []
    assert list((tmp_path / "signatures").iterdir()) == []
