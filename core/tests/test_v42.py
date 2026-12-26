"""Developer accounts: the owner gives and takes them; a developer sends a ZIP for review, nothing is public before
the owner publishes it; a new app opens first only for its developer; updates only for one's own apps; the kit.
External services see visits as coming from the Pi itself (the game's admin panel lets in only local addresses)."""
import io
import json
import zipfile

import pytest
from starlette.testclient import TestClient

from test_v8 import APP, login, yan  # noqa: F401  (fixture)

ADMIN = "yanos-abc12345.example.test"
OWNER = 100000001
DEV, OTHER = 7007, 8008


def zip_of(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n, b in files.items():
            z.writestr(n, b)
    return buf.getvalue()


GAME = zip_of({"index.html": '<!doctype html><script src="/_yanos/sdk.js"></script>', "yanos.json": json.dumps(
    {"id": "space-runner", "title": {"en": "Space Runner", "ru": "Бег"}, "icon": "🚀", "category": "games", "version": "1.0"})})


def admin_h(app):
    from test_v8 import COOKIE, hash_token, new_token
    app.db.touch_user({"id": OWNER, "first_name": "O"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), OWNER, ADMIN, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{ADMIN}"}


def test_developer_flow(yan):
    app, c = yan
    h, other = login(app, DEV), login(app, OTHER)
    assert c.get("/api/dev", headers=h).json() == {"is_dev": False}
    assert c.post("/api/dev/submit", headers=h, content=GAME).status_code == 404               # not a developer yet
    ah = admin_h(app)
    assert c.post(f"https://{ADMIN}/api/users/{DEV}/developer", headers=ah, json={"on": True}).json()["developer"]
    assert c.get("/api/me", headers=h).json()["is_dev"] is True
    assert c.post("/api/dev/submit", headers=h, content=b"not a zip").json()["error"] == "bad_zip"
    assert c.post("/api/dev/submit", headers=h, content=zip_of({"a.txt": "x"})).json()["error"] == "no_index"
    r = c.post("/api/dev/submit", headers=h, content=GAME).json()
    assert r["ok"] and r["title"] == "Space Runner" and r["sdk"]
    assert not any(a.get("kind") == "static" for a in app.db.custom_apps())                     # nothing public yet
    assert any(n["kind"] == "dev_submit" for n in app.launcher.notices._q("SELECT kind FROM notices WHERE tg_id=?", (OWNER,)))
    rv = c.get(f"https://{ADMIN}/api/dev-review", headers=ah).json()
    sid = rv["submissions"][0]["id"]
    assert rv["submissions"][0]["status"] == "pending" and rv["developers"][0]["tg_id"] == DEV
    assert c.get(f"https://{ADMIN}/api/dev-review/{sid}/zip", headers=ah).content == GAME
    ok = c.post(f"https://{ADMIN}/api/dev-review/{sid}", headers=ah, json={"decision": "approve", "note": "nice"}).json()
    app_id = ok["app"]
    mine = next(a for a in app.db.custom_apps() if a["id"] == app_id)
    assert mine["dev"] == DEV and mine["kind"] == "static"
    assert app.db.access_rules(app_id) == [{"app": app_id, "kind": "user", "target": DEV}]   # first only for its developer
    home = c.get("/api/dev", headers=h).json()
    assert home["apps"][0]["id"] == app_id and home["submissions"][0]["status"] == "approved"
    # an update: only for one's own app; another developer can not
    c.post(f"https://{ADMIN}/api/users/{OTHER}/developer", headers=ah, json={"on": True})
    assert c.post(f"/api/dev/submit?app={app_id}", headers=other, content=GAME).status_code == 403
    up = c.post(f"/api/dev/submit?app={app_id}", headers=h, content=GAME).json()
    back = c.post(f"https://{ADMIN}/api/dev-review/{up['id']}", headers=ah, json={"decision": "reject", "note": "fix the menu"})
    assert back.status_code == 200
    s = next(x for x in c.get("/api/dev", headers=h).json()["submissions"] if x["id"] == up["id"])
    assert s["status"] == "rejected" and s["note"] == "fix the menu"
    # pending limit, withdraw, kit
    ids = [c.post("/api/dev/submit", headers=h, content=GAME).json()["id"] for _ in range(3)]
    assert c.post("/api/dev/submit", headers=h, content=GAME).status_code == 429
    assert c.delete(f"/api/dev/submissions/{ids[0]}", headers=h).status_code == 200
    assert c.delete(f"/api/dev/submissions/{ids[1]}", headers=other).status_code == 404
    kit = zipfile.ZipFile(io.BytesIO(c.get("/api/dev/kit.zip", headers=h).content)).namelist()
    assert {"yanos-dev-kit/README.md", "yanos-dev-kit/RULES.md", "yanos-dev-kit/PROMPT_APP.md", "yanos-dev-kit/yanos-pack.py"} <= set(kit)
    assert any(n.startswith("yanos-dev-kit/example-minesweeper/") for n in kit)
    # taking the account back withdraws what waits
    c.post(f"https://{ADMIN}/api/users/{DEV}/developer", headers=ah, json={"on": False})
    assert c.get("/api/dev", headers=h).json() == {"is_dev": False}
    assert not app.launcher.devs.submissions(DEV, "pending")


def test_users_list_shows_developers(yan):
    app, c = yan
    login(app, DEV)
    app.launcher.devs.set_dev(DEV, True, OWNER)
    users = c.get(f"https://{ADMIN}/api/users", headers=admin_h(app)).json()["users"]
    assert next(u for u in users if u["tg_id"] == DEV)["developer"] is True
