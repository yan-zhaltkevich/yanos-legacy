"""Assistant agent loop, file cache with HTTP Range, bot Inbox (keep -> chat tidied), repeating reminders."""
import asyncio
import datetime as dt
import json

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import assistant, reminders
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token

OWNER, FRIEND = 100000001, 1001
APP = "os.example.test"


@pytest.fixture
def yan(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=b"k" * 32)
    app = YanOS(cfg)
    sent = []

    async def fake_api(method, **params):
        sent.append((method, params))
        return {"message_id": 77} if method == "sendMessage" else {}
    app.bot.api = fake_api
    app.bot.sent = sent
    with TestClient(app, base_url=f"https://{APP}") as c:
        yield app, c


def login(app, tg_id):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}", "language_code": "ru"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, APP, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{APP}"}


def test_assistant_uses_tools_on_own_data(yan):
    app, c = yan
    for a in ("todo", "calendar", "finance"):
        app.db.set_access(a, [("all", 0)])
    h = login(app, FRIEND)
    today = dt.date(2026, 10, 9)
    tools = assistant.Tools(app.db, FRIEND, lambda a: a in ("todo", "calendar", "finance"), today)
    script = iter([
        '{"tool": "add_task", "args": {"title": "Call dentist", "due": "2026-10-10", "priority": 1}}',
        '```json\n{"tool": "add_transaction", "args": {"type": "expense", "amount": "12.5", "category": "food", "note": "lunch"}}\n```',
        '{"tool": "add_meal", "args": {"items": [{"name": "x", "kcal": 1}]}}',   # no access to nutrition
        '{"tool": "list_tasks", "args": {"filter": "open"}}',
        '{"reply": "Done: task and expense added."}',
    ])
    seen = []

    async def call_ai(system, msgs):
        seen.append(msgs[-1]["text"])
        return next(script)
    out = asyncio.run(assistant.converse(call_ai, tools, assistant.system_prompt("ru", dt.datetime(2026, 10, 9, 9), ["add_task"], "U"), [{"role": "user", "text": "hi"}]))
    assert out["reply"].startswith("Done") and out["steps"] == ["add_task", "add_transaction", "add_meal", "list_tasks"]
    assert "no access" in seen[3] and "Call dentist" in seen[4]
    task = c.get("/api/docs/todo/tasks", headers=h).json()["items"][0]
    assert task["title"] == "Call dentist" and task["priority"] == 1 and task["due"] == "2026-10-10"
    tx = c.get("/api/docs/finance/tx", headers=h).json()["items"][0]
    assert tx["amount"] == 12.5 and tx["category"] == "food" and tx["date"] == "2026-10-09"
    # another user's data is never visible
    other = assistant.Tools(app.db, OWNER, lambda a: True, today)
    assert other.list_tasks()["tasks"] == []


def test_assistant_endpoint_needs_access_and_key(yan):
    app, c = yan
    h = login(app, FRIEND)
    assert c.post("/api/assistant/chat", headers=h, json={"messages": [{"role": "user", "text": "hi"}]}).status_code == 404
    app.db.set_access("assistant", [("all", 0)])
    r = c.post("/api/assistant/chat", headers=h, json={"messages": [{"role": "user", "text": "hi"}]})
    assert r.status_code == 502 and r.json()["error"] == "no_key"


def test_file_served_from_local_copy_with_range(yan):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    h = login(app, FRIEND)
    app.db.add_file({"id": "f1", "owner": FRIEND, "kind": "drive", "name": "a.txt", "size": 10, "mime": "text/plain", "tg_file_id": "X", "meta": "{}"})
    p = app.launcher.cache._path("f1")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"0123456789")
    r = c.get("/api/files/f1/content", headers={**h, "range": "bytes=2-5"})
    assert r.status_code == 206 and r.content == b"2345"
    assert c.get("/api/files/f1/content", headers=h).content == b"0123456789"
    c.delete("/api/files/f1", headers=h)
    assert not p.exists()


def test_bot_inbox_keep_tidies_chat(yan):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    h = login(app, FRIEND)
    asyncio.run(app.bot.handle({"update_id": 1, "message": {"message_id": 5, "from": {"id": FRIEND, "first_name": "F"},
        "chat": {"id": FRIEND, "type": "private"}, "document": {"file_id": "D", "file_unique_id": "u", "file_name": "doc.pdf", "file_size": 3}}}))
    f = c.get("/api/files?kind=drive", headers=h).json()["items"][0]
    assert f["meta"]["inbox"] == 1 and f["meta"]["chat"] == [5, 77]
    assert c.post(f"/api/files/{f['id']}/keep", headers=h, json={"folder": "Docs"}).json()["ok"]
    f = c.get("/api/files?kind=drive", headers=h).json()["items"][0]
    assert f["folder"] == "Docs" and "inbox" not in f["meta"] and "chat" not in f["meta"]
    deleted = sorted(p["message_id"] for m, p in app.bot.sent if m == "deleteMessage")
    assert deleted == [5, 77]


def test_repeating_event_reminder_rearms(yan):
    app, c = yan
    at = int(dt.datetime(2026, 10, 1, 9, 0).timestamp())
    app.db.touch_user({"id": FRIEND, "first_name": "F"}, status="approved")
    app.db.put_doc("calendar", FRIEND, "events", "e1", json.dumps({"title": "Gym", "date": "2026-10-01", "time": "09:30", "repeat": "weekly", "remind_at": at}))
    assert asyncio.run(reminders.scan_once(app.db, app.bot, now=at + 10)) == 1
    data = json.loads(app.db.doc("calendar", FRIEND, "events", "e1")["data"])
    assert data["remind_at"] == at + 7 * 86400 and data["reminded_for"] == at
    assert asyncio.run(reminders.scan_once(app.db, app.bot, now=at + 20)) == 0
    assert asyncio.run(reminders.scan_once(app.db, app.bot, now=at + 7 * 86400 + 5)) == 1
    assert reminders.next_time(int(dt.datetime(2026, 1, 31, 8).timestamp()), "monthly") == int(dt.datetime(2026, 2, 28, 8).timestamp())


def test_site_new_blocks_and_public_media(yan):
    from yanos_core import sites
    app, c = yan
    app.db.set_access("site", [("all", 0)])
    h = login(app, FRIEND)
    app.db.update_profile(FRIEND, real_first="Anna", real_last="Nowak")
    app.db.touch_user({"id": FRIEND, "first_name": "F"}, status="approved")
    c.post("/api/site/request", headers=h)
    s = app.db.site_by_owner(FRIEND)
    app.db.set_site_status(s["slug"], "approved")
    app.db.add_file({"id": "img12345", "owner": FRIEND, "kind": "drive", "name": "me.jpg", "size": 4, "mime": "image/jpeg", "tg_file_id": "T", "meta": "{}"})
    assert c.post("/api/site/media", headers=h, json={"file_id": "img12345"}).json()["value"] == "media:img12345"
    draft = c.get("/api/site", headers=h).json()["draft"]
    draft["blocks"] = [
        {"id": "h", "type": "hero", "style": {"bg": "accent", "align": "center"}, "data": {"en": {"name": "Anna", "photo": "media:img12345"}}},
        {"id": "s", "type": "stats", "data": {"en": {"title": "Numbers", "items": [{"value": "12+", "label": "years"}]}}},
        {"id": "f", "type": "faq", "data": {"en": {"items": [{"q": "Why?", "a": "Because."}]}}},
        {"id": "v", "type": "video", "data": {"en": {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}}},
        {"id": "x", "type": "pricing", "style": {"bg": "evil"}, "data": {"en": {"items": [{"name": "Basic", "price": "$10", "cta_url": "javascript:alert(1)", "cta_label": "Buy"}]}}},
    ]
    draft["theme"].update(font="rounded", width="wide", radius=24, look="flat")
    saved = c.put("/api/site/draft", headers=h, json=draft).json()["draft"]
    assert saved["blocks"][4]["style"]["bg"] == "auto" and saved["blocks"][4]["data"]["en"]["items"][0]["cta_url"] == ""
    assert saved["theme"]["font"] == "rounded" and saved["theme"]["radius"] == 24
    page = c.post("/api/site/render", headers=h, json={"draft": saved, "lang": "en"}).text
    assert "/api/files/img12345/content" in page and "youtube-nocookie.com/embed/dQw4w9WgXcQ" in page and "<details>" in page
    c.post("/api/site/publish", headers=h)
    host = f"https://{s['slug']}.example.test"
    public = c.get(f"{host}/en/").text
    assert "/media/img12345" in public and "javascript:" not in public
    p = app.launcher.cache._path("img12345"); p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(b"JPEG")
    assert c.get(f"{host}/media/img12345").content == b"JPEG"
    app.db.add_file({"id": "secret99", "owner": FRIEND, "kind": "drive", "name": "doc.pdf", "size": 4, "mime": "application/pdf", "tg_file_id": "T", "meta": "{}"})
    assert c.get(f"{host}/media/secret99").status_code == 404     # not made public
    assert c.post("/api/site/media", headers=h, json={"file_id": "secret99"}).status_code == 400   # not an image


def admin_login(app, host="yanos-abc12345.example.test"):
    token = new_token()
    app.db.touch_user({"id": OWNER, "first_name": "Owner"}, status="approved")
    app.db.create_session(hash_token(token), OWNER, host, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{host}"}


def test_uninstall_with_purge(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    h = login(app, FRIEND)
    c.get("/api/apps", headers=h)
    c.post("/api/docs/todo/tasks", headers=h, json={"title": "a"})
    assert c.get("/api/apps/todo/usage", headers=h).json()["docs"] == 1
    c.post("/api/apps/todo/uninstall", headers=h, json={})            # home only: data stays
    assert c.get("/api/apps/todo/usage", headers=h).json()["docs"] == 1 and "todo" not in c.get("/api/apps", headers=h).json()["home"]
    c.post("/api/apps/todo/uninstall", headers=h, json={"purge": True})
    assert c.get("/api/apps/todo/usage", headers=h).json()["docs"] == 0


def test_user_apps_ticks_and_link_apps_and_store_page(yan):
    app, c = yan
    A = "https://yanos-abc12345.example.test"
    adm = admin_login(app)
    h = login(app, FRIEND)
    r = c.post(f"{A}/api/users/{FRIEND}/apps", headers=adm, json={"grant": ["todo", "notes"], "term": "forever"})
    assert r.json()["ok"]
    c.post(f"{A}/api/users/{FRIEND}/apps", headers=adm, json={"grant": ["drive"], "term": "30"})
    ids = {a["id"] for a in c.get("/api/apps", headers=h).json()["apps"]}
    assert {"todo", "notes", "drive"} <= ids
    ua = {a["id"]: a for a in c.get(f"{A}/api/users/{FRIEND}/apps", headers=adm).json()["apps"]}
    assert ua["todo"]["personal"] and ua["drive"]["owned"]["until"]
    c.post(f"{A}/api/users/{FRIEND}/apps", headers=adm, json={"revoke": ["todo", "drive"]})
    assert not {"todo", "drive"} & {a["id"] for a in c.get("/api/apps", headers=h).json()["apps"]}
    # a link app added in the admin joins the catalogue with its name in the user's language
    n = c.post(f"{A}/api/custom-apps", headers=adm, json={"title": {"ru": "Погода", "en": "Weather"}, "url": "https://example.org/w", "icon": "⛅"}).json()
    assert n["id"].startswith("x.")
    c.post(f"{A}/api/users/{FRIEND}/apps", headers=adm, json={"grant": [n["id"]]})
    link = next(a for a in c.get("/api/apps", headers=h).json()["apps"] if a["id"] == n["id"])
    assert link["kind"] == "link" and link["title"] == "Погода" and link["url"] == "https://example.org/w"
    assert c.post(f"{A}/api/custom-apps", headers=adm, json={"title": {"en": "x"}, "url": "javascript:alert(1)"}).status_code == 400
    # store page: promo + descriptions per language
    c.put(f"{A}/api/store-meta/notes", headers=adm, json={"featured": True, "color": "#123456", "promo": {"title": {"ru": "Новое!", "en": "New!"}},
                                                            "desc": {"ru": "Коротко"}, "shots": ["nope"]})
    it = next(a for a in c.get("/api/store", headers=h).json()["apps"] if a["id"] == "notes")
    assert it["featured"] and it["promo"]["title"] == "Новое!" and it["description"] == "Коротко" and it["shots"] == [] and it["tint"] == "#123456"
    c.delete(f"{A}/api/custom-apps/{n['id']}", headers=adm)
    assert n["id"] not in {a["id"] for a in c.get("/api/apps", headers=h).json()["apps"]}


def test_ai_key_model_can_change(yan):
    from yanos_core import crypto
    app, c = yan
    app.db.set_access("ai", [("all", 0)])
    h = login(app, FRIEND)
    app.db.put_secret(FRIEND, "G", "gemini", "bad-model", "…1234", crypto.encrypt(b"k" * 32, FRIEND, "KEY-1234567890"), True)
    assert c.put("/api/ai/keys/G", headers=h, json={"model": "gemini-2.5-flash"}).json()["ok"]
    assert c.get("/api/ai/keys", headers=h).json()["keys"][0]["model"] == "gemini-2.5-flash"
    assert c.put("/api/ai/keys/nope", headers=h, json={"model": "x"}).status_code == 404
