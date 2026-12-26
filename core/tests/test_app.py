import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN, make_init_data
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token, project_key, verify_user

OWNER = 100000001
ADMIN = "yanos-abc12345.example.test"
SITE = "site.example.test"
API = "api.example.test"
MASTER = b"k" * 32


class Echo(BaseHTTPRequestHandler):
    def _reply(self):
        length = int(self.headers.get("content-length") or 0)
        body = json.dumps({"path": self.path, "method": self.command, "headers": dict(self.headers),
                           "body": self.rfile.read(length).decode()}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("set-cookie", "app=1; Path=/")
        self.send_header("set-cookie", "__Host-yanos=evil; Path=/")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = _reply

    def log_message(self, *a):
        pass


@pytest.fixture(scope="module")
def upstream():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Echo)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1]
    srv.shutdown()


@pytest.fixture
def yan(tmp_path, upstream):
    (tmp_path / "projects/site/public").mkdir(parents=True)
    (tmp_path / "projects/site/public/index.html").write_text("<h1>site</h1>")
    (tmp_path / "secret.txt").write_text("nope")
    (tmp_path / "releases.json").write_text(json.dumps({"current": "r20261007-1200-abcdef1", "history": [
        {"tag": "r20261007-1200-abcdef1", "status": "ok", "ts": 1, "note": "", "subject": "first"}]}))
    (tmp_path / "projects.json").write_text(json.dumps({"projects": [
        {"name": "site", "title": "Site", "type": "static", "subdomain": "site", "port": None},
        {"name": "api", "title": "Api", "type": "web", "subdomain": "api", "port": upstream},
    ]}))
    cfg = Config(domain="example.test", admin_host=ADMIN, owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json",
                 projects_root=tmp_path / "projects", ctl_socket=tmp_path / "none.sock",
                 releases_file=tmp_path / "releases.json",
                 background=False, bot_token=BOT_TOKEN, master_key=MASTER)
    app = YanOS(cfg)
    with TestClient(app, base_url=f"https://{ADMIN}") as client:
        yield app, client


def session(app, host, tg_id=OWNER, status="approved"):
    app.db.touch_user({"id": tg_id, "first_name": "U"}, status=status)
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, host, 3600)
    return {"cookie": f"{COOKIE}={token}; other=1"}


def get(client, host, path="/", **kw):
    return client.get(f"https://{host}{path}", **kw)


def test_unknown_host_is_empty_404(yan):
    _, c = yan
    r = get(c, "random.example.test")
    assert r.status_code == 404 and r.content == b""


def test_health_on_any_host(yan):
    _, c = yan
    assert get(c, "whatever.example.test", "/_yanos/health").json()["ok"] is True


def test_admin_requires_owner(yan):
    app, c = yan
    r = get(c, ADMIN, headers={"accept": "text/html"})
    assert r.status_code == 401 and "Вход через Telegram" in r.text
    assert get(c, ADMIN, "/api/overview").status_code == 404
    assert get(c, ADMIN, headers=session(app, ADMIN)).status_code == 200
    stranger = session(app, ADMIN, tg_id=5)
    assert get(c, ADMIN, "/api/overview", headers=stranger).status_code == 404
    ok = get(c, ADMIN, "/api/overview", headers=session(app, ADMIN))
    assert ok.status_code == 200 and {p["name"] for p in ok.json()["projects"]} == {"site", "api"}
    assert "frame-ancestors" in ok.headers["content-security-policy"]


def test_admin_post_needs_csrf_header_and_origin(yan):
    app, c = yan
    h = session(app, ADMIN)
    url = f"https://{ADMIN}/api/projects/api/restart"
    assert c.post(url, headers=h).status_code == 403
    assert c.post(url, headers={**h, "x-yanos": "1", "origin": "https://evil.test"}).status_code == 403
    # passes the guard; the root helper is absent in tests, so the action itself fails
    assert c.post(url, headers={**h, "x-yanos": "1", "origin": f"https://{ADMIN}"}).status_code == 500


def test_session_is_bound_to_host(yan):
    app, c = yan
    r = get(c, SITE, headers={**session(app, ADMIN), "accept": "text/html"})
    assert r.status_code == 401


def test_static_project_and_traversal(yan):
    app, c = yan
    h = session(app, SITE)
    assert "site" in get(c, SITE, headers=h).text
    assert get(c, SITE, "/../../secret.txt", headers=h).status_code == 404
    assert get(c, SITE, "/%2e%2e/%2e%2e/secret.txt", headers=h).status_code == 404


def test_non_owner_gets_nothing_from_projects(yan):
    app, c = yan
    assert get(c, SITE, headers=session(app, SITE, tg_id=5)).status_code == 404


def test_proxy_strips_session_and_signs_user(yan):
    app, c = yan
    h = {**session(app, API), "x-yanos-user": "forged", "cf-connecting-ip": "1.2.3.4"}
    r = get(c, API, "/x?y=1", headers=h)
    assert r.status_code == 200
    seen = {k.lower(): v for k, v in r.json()["headers"].items()}
    assert r.json()["path"] == "/x?y=1"
    assert seen["cookie"] == "other=1"
    assert seen["x-forwarded-for"] == "1.2.3.4"
    user = verify_user(project_key(MASTER, "api"), seen["x-yanos-user"])
    assert user["id"] == OWNER and user["role"] == "owner"
    cookies = r.headers.get_list("set-cookie")
    assert any(v.startswith("app=1") for v in cookies) and not any("__Host-yanos" in v for v in cookies)


def test_proxy_blocks_cross_site_post(yan):
    app, c = yan
    h = session(app, API)
    assert c.post(f"https://{API}/do", headers={**h, "origin": "https://evil.test"}).status_code == 403
    r = c.post(f"https://{API}/do", headers={**h, "origin": f"https://{API}"}, content=b"hi")
    assert r.status_code == 200 and r.json()["body"] == "hi"


def test_miniapp_login(yan):
    app, c = yan
    url = f"https://{ADMIN}/_yanos/auth/telegram"
    r = c.post(url, json={"initData": make_init_data({"id": OWNER, "first_name": "Ян"})})
    assert r.status_code == 200 and COOKIE in r.headers["set-cookie"] and "Partitioned" in r.headers["set-cookie"]
    stranger = c.post(url, json={"initData": make_init_data({"id": 42, "first_name": "X"})})
    assert stranger.status_code == 404
    assert app.db.get_user(42)["status"] == "pending"
    bad = make_init_data({"id": OWNER}).replace("auth_date=", "auth_date=1")
    assert c.post(url, json={"initData": bad}).status_code == 403


def test_browser_login_via_bot(yan):
    app, c = yan
    base = f"https://{ADMIN}/_yanos/auth"
    s = c.post(f"{base}/start").json()
    assert s["link"].startswith("https://t.me/yan_os_bot?start=login_") and len(s["match"]) == 4
    assert c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]}).json()["pending"] is True
    assert c.post(f"{base}/poll", json={"code": s["code"], "secret": "wrong"}).status_code == 410
    app.db.touch_user({"id": OWNER}, status="approved")
    app.db.confirm_login_code(s["code"], OWNER)
    r = c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]})
    assert r.status_code == 200 and COOKIE in r.headers["set-cookie"]
    assert c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]}).status_code == 410
    # a code issued for the admin host cannot be redeemed on a project host
    s2 = c.post(f"{base}/start").json()
    app.db.confirm_login_code(s2["code"], OWNER)
    assert c.post(f"https://{SITE}/_yanos/auth/poll", json={"code": s2["code"], "secret": s2["secret"]}).status_code == 410


def test_releases_api(yan):
    app, c = yan
    h = session(app, ADMIN)
    r = get(c, ADMIN, "/api/releases", headers=h)
    assert r.json()["current"] == "r20261007-1200-abcdef1"
    assert get(c, ADMIN, "/api/overview", headers=h).json()["release"] == "r20261007-1200-abcdef1"
    assert c.post(f"https://{ADMIN}/api/releases/rollback", headers=h).status_code == 403
    assert c.post(f"https://{ADMIN}/api/releases/nuke", headers={**h, "x-yanos": "1"}).status_code == 404


def test_held_release_hidden_once_installed(tmp_path):
    from yanos_core.projects import read_releases
    f = tmp_path / "r.json"
    f.write_text(json.dumps({"current": "r1", "held": {"tag": "r1", "changed": ["x"]}}))
    assert read_releases(f)["held"] is None
    f.write_text(json.dumps({"current": "r1", "held": {"tag": "r2", "changed": ["x"]}}))
    assert read_releases(f)["held"]["tag"] == "r2"
