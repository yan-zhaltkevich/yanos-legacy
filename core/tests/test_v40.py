"""External services: something that already runs on the Pi on its own (the friend's game and its admin panel) is
shown at its own subdomain behind the YanOS login, only to people with access; YanOS never runs or changes it.
The owner copies the sign-in key for the service's author from the admin."""
import importlib.machinery
import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.projects import Project
from yanos_core.security import hash_token, new_token, project_key, verify_user

OWNER = 100000001
ADMIN = "yanos-abc12345.example.test"
EXT = "myob-admin.example.test"
MASTER = b"k" * 32
ROOT = Path(__file__).resolve().parents[2]


class Panel(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"path": self.path, "user": self.headers.get("X-YanOS-User"), "xff": self.headers.get("X-Forwarded-For")}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("set-cookie", "panel=1; Path=/")
        self.send_header("content-length", str(len(body)))
        self.send_header("connection", "close")       # one request per connection: the proxy never reuses a closed one
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


@pytest.fixture
def yan(tmp_path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Panel)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    (tmp_path / "projects.json").write_text(json.dumps({"projects": [
        {"name": "myob-admin", "title": "MYOB admin", "type": "external", "subdomain": "myob-admin", "port": srv.server_address[1], "launcher": True},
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


def test_external_is_shown_not_run():
    p = Project(name="x", title="X", type="external", subdomain="x", port=8001)
    assert p.serves_http and not p.has_process


def test_external_service_behind_the_login(yan):
    app, c = yan
    assert c.get(f"https://{EXT}/", headers={"accept": "text/html"}).status_code == 401          # no YanOS login
    assert c.get(f"https://{EXT}/", headers=session(app, EXT, tg_id=5)).status_code == 404       # no access
    r = c.get(f"https://{EXT}/admin?x=1", headers=session(app, EXT))
    assert r.status_code == 200 and r.json()["path"] == "/admin?x=1" and "panel=1" in r.headers["set-cookie"]
    assert r.json()["xff"] is None                    # a panel that lets in only the Pi itself is not refused
    assert verify_user(project_key(MASTER, "myob-admin"), r.json()["user"])["id"] == OWNER
    app.db.set_access("p.myob-admin", [("user", 5)])                                               # the owner gives access
    assert c.get(f"https://{EXT}/", headers=session(app, EXT, tg_id=5)).status_code == 200


def test_owner_copies_the_key(yan):
    app, c = yan
    h = session(app, ADMIN)
    r = c.get(f"https://{ADMIN}/api/projects/myob-admin/key", headers=h)
    assert r.status_code == 200 and bytes.fromhex(r.json()["key"]) == project_key(MASTER, "myob-admin")
    view = c.get(f"https://{ADMIN}/api/projects/myob-admin", headers=h).json()
    assert view["type"] == "external" and view["status"] is None
    assert c.get(f"https://{ADMIN}/api/projects/myob-admin/key", headers=session(app, ADMIN, tg_id=5)).status_code == 404


def _apply():
    loader = importlib.machinery.SourceFileLoader("yanos_apply_ext", str(ROOT / "deploy/pi/yanos-apply"))
    spec = importlib.util.spec_from_loader("yanos_apply_ext", loader)
    m = importlib.util.module_from_spec(spec)
    loader.exec_module(m)
    return m


@pytest.mark.skipif(not (ROOT / "projects/myob").is_dir(), reason="the private projects are not in the public archive")
def test_manifests(tmp_path):
    apply = _apply()
    ms = {m["name"]: m for m in apply.load_all(ROOT)}
    assert ms["myob-admin"]["type"] == "external" and ms["myob-admin"]["port"] == 8001 and ms["myob-admin"]["subdomain"] == "myob-admin"
    assert ms["myob"]["port"] == 8000 and ms["myob"]["subdomain"] == "myob-play"
    ports = apply.assign_ports(list(ms.values()), {})
    assert "myob" not in ports and "myob-admin" not in ports                                    # no YanOS port taken
    for bad in ('type = "external"', 'type = "external"\nport = 7000', 'type = "external"\nport = 7100'):
        d = tmp_path / "bad"
        d.mkdir(exist_ok=True)
        (d / "yanos.toml").write_text(bad, encoding="utf-8")
        with pytest.raises(apply.ManifestError, match="port"):
            apply.load_manifest(d)
