"""Links in admin emails that pass through login on the way to an admin page."""

from urllib.parse import quote


def admin_login_url(base: str, path: str) -> str:
    """Login link that lands on ``path`` after sign-in.

    The redirect is fully percent-encoded, so a path that holds a ``?`` (e.g.
    ``/admin/jobs/5?stage=new``) survives as one query value. LoginPage decodes
    it and follows it only if it starts with ``/`` and resolves to the same
    origin. ``path`` must be a site path: ``//host`` and ``/\\host`` would
    point off-site in a browser, so they are refused here too.
    """
    if not path.startswith("/") or path[1:2] in ("/", "\\"):
        raise ValueError(f"not a site path: {path!r}")
    return f"{base}/login?redirect=" + quote(path, safe="")


def pending_companies_login_url(base: str) -> str:
    """Login link to the companies waiting for approval.

    ``view=pending`` is read by ``AdminCompaniesPage``; without it the page
    opens the active tab, where a company waiting for approval isn't listed.
    """
    return admin_login_url(base, "/admin/companies?view=pending")
