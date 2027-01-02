"""The unsubscribe link in the status-update emails (#1287).

``/api/email/unsubscribe?token=`` is the ``List-Unsubscribe`` URI:

* ``POST`` unsubscribes. A mail client sends it for RFC 8058 one-click
  (form body ``List-Unsubscribe=One-Click``, ignored: the token is the proof,
  as it is for the site's confirm page, which posts here too). No login, no
  cookies, never a redirect: RFC 8058 clients don't follow one.
* ``GET`` only redirects to the site's confirm page. Link scanners fetch every
  URL in an email, so a GET must never change anything.

The token is ``email_optout.unsubscribe_token``: signed, no expiry.
"""

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import client_ip
from rs_api.infrastructure.limiter import limiter
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.services.candidate.email_preferences import unsubscribe_by_token

router = APIRouter(prefix="/api/email", tags=["email"])

# Generous: a mail provider's one-click POSTs for many recipients can share an
# address, and each is one cheap write. It bounds guessing, though a guess
# needs a 128-bit MAC anyway.
_RATE = "30/minute"


@router.get("/unsubscribe", status_code=status.HTTP_303_SEE_OTHER)
@limiter.limit(_RATE)
async def unsubscribe_page(request: Request, token: str = "") -> RedirectResponse:
    """Send a browser to the site's confirm page. Changes nothing."""
    return RedirectResponse(
        f"/unsubscribe?token={quote(token)}", status_code=status.HTTP_303_SEE_OTHER
    )


@router.post("/unsubscribe")
@limiter.limit(_RATE)
async def unsubscribe(
    request: Request,
    token: str = "",
    session: AsyncSession = Depends(get_session),
) -> dict[str, bool]:
    """Stop the status-update emails of the candidate the token was made for.

    Idempotent. 400 ``invalid_unsubscribe_token`` when the token is not ours.
    """
    async with transactional(session):
        ok = await unsubscribe_by_token(token, session, ip_address=client_ip(request))
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="invalid_unsubscribe_token",
        )
    return {"unsubscribed": True}
