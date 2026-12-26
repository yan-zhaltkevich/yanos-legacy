"""open_paths: a project may open GET paths without the YanOS login for clients that sign in on their own (the Android
app «Своё дело» asking for its updates with a personal token, projects/svoe-delo). Everything else stays behind it."""
import importlib.machinery
import importlib.util
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token, project_key, verify_user

OWNER = 100000001
ADMIN = "yanos-abc12345.example.test"
SD = "svoe-delo.example.test"
MASTER = b"k" * 32
ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(not (ROOT / "projects/svoe-delo").is_dir(), reason="the private projects are not in the public archive")


class Echo(BaseHTTPRequestHandler):
    def _answer(self):
        body = json.dumps({"path": self.path, "user": self.headers.get("X-YanOS-User"), "method": self.command}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.send_header("connection", "close")
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = _answer

    def log_message(self, *a):
        pass


@pytest.fixture
def yan(tmp_path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Echo)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    (tmp_path / "projects.json").write_text(json.dumps({"projects": [
        {"name": "svoe-delo", "title": "SD", "type": "web", "subdomain": "svoe-delo", "port": srv.server_address[1],
         "open_paths": ["/app/"]},
    ]}))
    cfg = Config(domain="example.test", admin_host=ADMIN, owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path / "projects",
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "releases.json",
                 background=False, bot_token=BOT_TOKEN, master_key=MASTER)
    app = YanOS(cfg)
    with TestClient(app, base_url=f"https://{ADMIN}") as client:
        yield app, client
    srv.shutdown()


def session(app, host, tg_id=OWNER):
    app.db.touch_user({"id": tg_id, "first_name": "U"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, host, 3600)
    return {"cookie": f"{COOKIE}={token}"}


def test_open_path_needs_no_login_and_gets_no_user(yan):
    app, c = yan
    r = c.get(f"https://{SD}/app/latest?t=x", headers={"X-YanOS-User": "forged"})
    assert r.status_code == 200 and r.json()["path"] == "/app/latest?t=x"
    assert r.json()["user"] is None                                         # the forged header is dropped, none added
    assert c.get(f"https://{SD}/", headers={"accept": "text/html"}).status_code == 401      # the rest: the login
    assert c.get(f"https://{SD}/apk/x.apk").status_code == 401


def test_open_path_is_read_only_and_exact(yan):
    app, c = yan
    assert c.post(f"https://{SD}/app/latest").status_code == 401           # not GET: behind the login as always
    assert c.get(f"https://{SD}/application").status_code == 401           # a prefix, not a word start
    assert c.get(f"https://{SD}/app/..%2Fapk/x").status_code == 401        # no way out of the open folder


def test_open_path_signs_only_people_with_access(yan):
    app, c = yan
    r = c.get(f"https://{SD}/app/latest", headers=session(app, SD))
    assert verify_user(project_key(MASTER, "svoe-delo"), r.json()["user"])["id"] == OWNER
    r = c.get(f"https://{SD}/app/latest", headers=session(app, SD, tg_id=5))       # logged in, but no access
    assert r.status_code == 200 and r.json()["user"] is None


def _apply():
    loader = importlib.machinery.SourceFileLoader("yanos_apply_open", str(ROOT / "deploy/pi/yanos-apply"))
    spec = importlib.util.spec_from_loader("yanos_apply_open", loader)
    m = importlib.util.module_from_spec(spec)
    loader.exec_module(m)
    return m


def test_manifest_checks_open_paths(tmp_path):
    m = _apply()
    d = tmp_path / "svoe-delo"
    d.mkdir()
    base = 'type = "web"\nstart = "python serve.py"\n'
    for bad in ('open_paths = ["app"]', 'open_paths = ["/"]', 'open_paths = ["/a/../"]', 'open_paths = "/app/"',
                'open_paths = ["/a/", "/b/", "/c/", "/d/", "/e/"]'):
        (d / "yanos.toml").write_text(base + bad)
        with pytest.raises(m.ManifestError):
            m.load_manifest(d)
    (d / "yanos.toml").write_text('type = "static"\nopen_paths = ["/app/"]')
    with pytest.raises(m.ManifestError):
        m.load_manifest(d)
    (d / "yanos.toml").write_text(base + 'open_paths = ["/app/"]')
    man = m.load_manifest(d)
    assert man["open_paths"] == ["/app/"] and m.registry_entry(man, 7105)["open_paths"] == ["/app/"]


def test_the_real_manifest_loads():
    m = _apply()
    man = m.load_manifest(ROOT / "projects" / "svoe-delo")
    assert man["open_paths"] == ["/app/"] and man["subdomain"] == "svoe-delo" and man["venv"] == "core"


# --- the project itself ---------------------------------------------------------------------------------------------

@pytest.fixture
def sd(tmp_path, monkeypatch):
    key = project_key(MASTER, "svoe-delo")
    monkeypatch.setenv("YANOS_USER_KEY", key.hex())
    monkeypatch.setenv("YANOS_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("SD_DEV_USER", raising=False)
    path = ROOT / "projects" / "svoe-delo" / "serve.py"
    spec = importlib.util.spec_from_file_location("svoe_delo_serve", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    rel = tmp_path / "releases"
    rel.mkdir()
    (rel / "svoe-delo-0.1.0-1.apk").write_bytes(b"PK apk")
    (rel / "latest.json").write_text(json.dumps({"versionCode": 1, "versionName": "0.1.0", "file": "svoe-delo-0.1.0-1.apk",
                                                  "sha256": "ab", "size": 6, "notes": "<b>первая</b>", "date": "2026-10-22"}))
    return mod, key, TestClient(mod.app, base_url="http://127.0.0.1")


def _header(key, tg_id=OWNER):
    from yanos_core.security import sign_user
    return {"X-YanOS-User": sign_user(key, {"id": tg_id, "name": "Ян"})}


def test_page_gives_apk_and_personal_link(sd):
    mod, key, c = sd
    assert c.get("/").status_code == 401
    r = c.get("/", headers=_header(key))
    assert r.status_code == 200 and "0.1.0" in r.text and "&lt;b&gt;первая" in r.text      # notes escaped
    assert f"svoedelo://pair?t={mod.token_for(OWNER)}" in r.text
    assert c.get("/apk/svoe-delo-0.1.0-1.apk", headers=_header(key)).content == b"PK apk"
    assert c.get("/apk/svoe-delo-0.1.0-1.apk").status_code == 401
    assert c.get("/apk/latest.json", headers=_header(key)).status_code == 404               # only APKs by name


def test_app_asks_with_its_token(sd):
    mod, key, c = sd
    t = mod.token_for(OWNER)
    r = c.get(f"/app/latest?t={t}")
    assert r.status_code == 200 and r.json()["versionCode"] == 1 and r.json()["url"] == f"/app/apk/svoe-delo-0.1.0-1.apk?t={t}"
    assert c.get(r.json()["url"]).content == b"PK apk"
    for bad in ("", "x", f"{OWNER}.00", f"{OWNER + 1}.{t.split('.')[1]}"):
        assert c.get(f"/app/latest?t={bad}").status_code == 403
        assert c.get(f"/app/apk/svoe-delo-0.1.0-1.apk?t={bad}").status_code == 403
    assert c.get(f"/app/apk/..%2Flatest.json?t={t}").status_code == 404


def test_no_key_no_tokens(sd, monkeypatch):
    mod, key, c = sd
    t = mod.token_for(OWNER)
    monkeypatch.setattr(mod.host, "key", b"")
    assert c.get(f"/app/latest?t={t}").status_code == 403
