from urllib.parse import parse_qs, urlsplit

import pytest

from rs_shared.services.utils.admin_links import (
    admin_login_url,
    company_jobs_login_url,
    pending_companies_login_url,
)


def test_admin_login_url_encodes_the_whole_redirect():
    url = admin_login_url("https://rs.test", "/admin/jobs/5?stage=new")

    assert url == "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F5%3Fstage%3Dnew"
    # One query value, decoded back to the path (the ?stage= is not split off).
    assert parse_qs(urlsplit(url).query) == {"redirect": ["/admin/jobs/5?stage=new"]}


def test_pending_companies_login_url_opens_the_pending_tab():
    url = pending_companies_login_url("https://rs.test")

    assert parse_qs(urlsplit(url).query) == {
        "redirect": ["/admin/companies?view=pending"]
    }


def test_company_jobs_login_url_lands_on_the_company_jobs_page():
    url = company_jobs_login_url("https://rs.test")

    assert url == "https://rs.test/login?redirect=%2Fcompany%2Fjobs"


@pytest.mark.parametrize(
    "path",
    [
        "admin/jobs/5",
        "//evil.example/admin",
        "/\\evil.example/admin",
        "https://evil.example/admin",
        "",
    ],
)
def test_admin_login_url_refuses_a_path_that_is_not_a_site_path(path):
    with pytest.raises(ValueError):
        admin_login_url("https://rs.test", path)
