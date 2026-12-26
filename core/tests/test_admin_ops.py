import json
import time

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import crypto
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token

OWNER, OLD, NEW = 100000001, 2001, 2002
ADMIN, APP = "yanos-abc12345.example.test", "os.example.test"
MASTER = b"k" * 32


@pytest.fixture
def yan(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host=ADMIN, owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=MASTER)
    app = YanOS(cfg)

    async def fake_api(method, **params):
        return {"message_id": 1}
    app.bot.api = fake_api
    with TestClient(app, base_url=f"https://{ADMIN}") as c:
        yield app, c


def session(app, tg_id, host, status="approved"):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}"}, status=status)
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, host, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{host}"}


def test_load_journal_totals_cost_and_heat(yan):
    app, c = yan
    t0 = (int(time.time()) // 60 - 120) * 60
    rows = [("myob.service", 1, 50.0, 1024 ** 3)] * 1
    for i in range(120):                       # 2 hours: 1 h at 50 % CPU / 1 GB, 1 h down
        active = 1 if i < 60 else 0
        app.db.record_load(t0 + i * 60, [("yanos-core.service", active, 50.0 if active else 0.0, 1024 ** 3 if active else 0)], None)
    s = c.get("/api/service/yanos-core.service", headers=session(app, OWNER, ADMIN)).json()
    assert s["totals"]["up_hours"] == 1.0 and s["totals"]["down_hours"] == 1.0
    assert round(s["totals"]["cpu_hours"], 2) == 0.5 and round(s["totals"]["gb_hours"], 2) == 1.0
    assert s["cost"]["usage"] == round(0.5 * 0.03238 + 1.0 * 0.00356, 4)
    assert s["heat"] and all(0 <= h["h"] < 24 and 0 <= h["d"] < 7 for h in s["heat"])
    assert c.get("/api/service/sshd.service", headers=session(app, OWNER, ADMIN)).status_code == 404
    c.put("/api/rates", headers=session(app, OWNER, ADMIN), json={"vcpu_hour": 0.1})
    assert c.get("/api/service/yanos-core.service", headers=session(app, OWNER, ADMIN)).json()["rates"]["vcpu_hour"] == 0.1
    assert rows  # keep linters quiet


def test_transfer_moves_data_and_rekeys_secrets(yan):
    app, c = yan
    app.db.touch_user({"id": OLD, "first_name": "Old"}, status="approved")
    app.db.update_profile(OLD, real_first="Anna", nickname="ann")
    yid = app.db.ensure_yanos_id(OLD)
    app.db.put_doc("todo", OLD, "tasks", "t1", json.dumps({"title": "keep me"}))
    app.db.put_secret(OLD, "gemini", "gemini", "", "…1234", crypto.encrypt(MASTER, OLD, "SECRETKEY-1234"), True)
    app.db.touch_user({"id": NEW, "first_name": "New"}, status="pending")
    r = c.post(f"/api/users/{OLD}/transfer", headers=session(app, OWNER, ADMIN), json={"to": NEW})
    assert r.json()["ok"]
    new = app.db.get_user(NEW)
    assert new["status"] == "approved" and new["yanos_id"] == yid and new["real_first"] == "Anna"
    assert app.db.get_user(OLD)["status"] == "merged"
    assert app.db.doc("todo", NEW, "tasks", "t1") and not app.db.doc("todo", OLD, "tasks", "t1")
    blob = app.db.secret_blob(NEW, None)["ciphertext"]
    assert crypto.decrypt(MASTER, NEW, blob) == "SECRETKEY-1234"


def test_ban_with_reason(yan):
    app, c = yan
    app.db.touch_user({"id": OLD, "first_name": "Spam"}, status="approved")
    c.post(f"/api/users/{OLD}/ban", headers=session(app, OWNER, ADMIN), json={"reason": "spam links"})
    u = app.db.get_user(OLD)
    assert u["status"] == "blocked" and u["ban_reason"] == "spam links"


def test_support_mode_is_read_only_and_logged(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    app.db.touch_user({"id": OLD, "first_name": "Help"}, status="approved")
    app.db.put_doc("todo", OLD, "tasks", "t1", json.dumps({"title": "user task"}))
    url = c.post(f"/api/users/{OLD}/support", headers=session(app, OWNER, ADMIN)).json()["url"]
    r = c.get(url.replace(f"https://{APP}", f"https://{APP}"), follow_redirects=False)
    assert r.status_code == 302
    cookie = r.headers["set-cookie"].split(";")[0]
    h = {"cookie": cookie, "x-yanos": "1", "origin": f"https://{APP}"}
    me = c.get(f"https://{APP}/api/me", headers=h).json()
    assert me["audit"] is True and me["tg_id"] == OLD and me["is_owner"] is False
    assert [t["title"] for t in c.get(f"https://{APP}/api/docs/todo/tasks", headers=h).json()["items"]] == ["user task"]
    assert c.post(f"https://{APP}/api/docs/todo/tasks", headers=h, json={"title": "x"}).status_code == 403
    assert any(a["action"] == "support_mode_open" for a in app.db.recent_audit())
