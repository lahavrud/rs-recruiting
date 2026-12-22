from urllib.parse import parse_qs, urlsplit

from rs_shared.services.utils.admin_links import admin_login_url


def test_admin_login_url_encodes_the_whole_redirect():
    url = admin_login_url("https://rs.test", "/admin/jobs/5?stage=new")

    assert url == "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F5%3Fstage%3Dnew"
    # One query value, decoded back to the path (the ?stage= is not split off).
    assert parse_qs(urlsplit(url).query) == {"redirect": ["/admin/jobs/5?stage=new"]}
