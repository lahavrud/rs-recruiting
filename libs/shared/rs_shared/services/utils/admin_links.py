"""Links in admin emails that pass through login on the way to an admin page."""

from urllib.parse import quote


def admin_login_url(base: str, path: str) -> str:
    """Login link that lands on ``path`` after sign-in.

    The redirect is fully percent-encoded, so a path that holds a ``?`` (e.g.
    ``/admin/jobs/5?stage=new``) survives as one query value; LoginPage decodes
    it and accepts any value starting with ``/``.
    """
    return f"{base}/login?redirect=" + quote(path, safe="")
