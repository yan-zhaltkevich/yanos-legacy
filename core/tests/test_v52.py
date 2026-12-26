"""The public site about YanOS at yanos.<domain> (site/, core/yanos_core/public_site.py): open to everyone, static,
read-only, nothing outside site/ and nothing but known file types."""
import json

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import public_site
from yanos_core.app import YanOS
from yanos_core.config import Config

SITE = "https://yanos.example.test"


@pytest.fixture
def c(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=1, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path / "projects",
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "releases.json",
                 background=False, bot_token=BOT_TOKEN, master_key=b"k" * 32)
    with TestClient(YanOS(cfg), base_url=SITE) as client:
        yield client


def test_the_site_is_open_to_everyone(c):
    r = c.get(f"{SITE}/")
    assert r.status_code == 200 and "YanOS" in r.text and r.headers["content-type"].startswith("text/html")
    assert "script-src 'self'" in r.headers["content-security-policy"] and "set-cookie" not in r.headers
    assert r.headers["cache-control"] == "no-cache"
    assert '/site.css?v=' in r.text and '/site.js?v=' in r.text          # a new release: new addresses
    assert "immutable" in c.get(f"{SITE}/site.css?v=1").headers["cache-control"]
    css = c.get(f"{SITE}/site.css")
    assert css.status_code == 200 and css.headers["content-type"].startswith("text/css")
    assert c.get(f"{SITE}/logo.svg").headers["content-type"] == "image/svg+xml"
    lic = c.get(f"{SITE}/license.txt")
    assert lic.status_code == 200 and "Yan Zhaltkevich" in lic.text and lic.headers["content-type"].startswith("text/plain")
    assert "Third-party" in c.get(f"{SITE}/third-party.txt").text


def test_nothing_else_is_served(c):
    assert c.post(f"{SITE}/").status_code == 405
    assert c.get(f"{SITE}/nothing.html").status_code == 404
    assert c.get(f"{SITE}/..%2Fcore%2Frequirements.txt").status_code == 404
    assert c.get(f"{SITE}/../pyproject.toml").status_code == 404


def test_find_keeps_to_the_folder(tmp_path):
    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "a.css").write_text("x")
    (tmp_path / "site" / "a.py").write_text("x")
    (tmp_path / "site" / ".hidden.css").write_text("x")
    (tmp_path / "secret.css").write_text("x")
    root = tmp_path / "site"
    assert public_site.find("/a.css", root) == (root / "a.css").resolve()
    for bad in ("/a.py", "/.hidden.css", "/../secret.css", "/%2e%2e/secret.css"):
        assert public_site.find(bad, root) is None
