import json

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import crypto, reminders, sites
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token

OWNER, FRIEND, OTHER = 100000001, 1001, 1002
APP = "os.example.test"
ADMIN = "yanos-abc12345.example.test"
MASTER = b"k" * 32


@pytest.fixture
def yan(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host=ADMIN, owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=MASTER)
    app = YanOS(cfg)
    sent = []

    async def fake_api(method, **params):
        sent.append((method, params))
        return {}
    app.bot.api = fake_api
    app.bot.sent = sent
    with TestClient(app, base_url=f"https://{APP}") as c:
        yield app, c


def login(app, tg_id, host=APP, status="approved", **profile):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}", "language_code": "pl"}, status=status)
    if profile:
        app.db.update_profile(tg_id, **profile)
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, host, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{host}"}


def test_launcher_needs_approved_user(yan):
    app, c = yan
    assert c.get("/", headers={"accept": "text/html"}).status_code == 401
    assert c.get("/api/me").status_code == 401
    assert c.get("/api/me", headers=login(app, OTHER, status="pending")).status_code == 401
    r = c.get("/api/me", headers=login(app, FRIEND))
    assert r.status_code == 200 and r.json()["lang"] == "pl" and len(r.json()["yanos_id"]) == 6


def test_app_visibility_follows_access_rules(yan):
    app, c = yan
    h = login(app, FRIEND)
    assert c.get("/api/apps", headers=h).json()["apps"] == []
    gid = app.db.create_group("Friends")
    app.db.set_member(gid, FRIEND, True)
    app.db.set_access("todo", [("group", gid)])
    app.db.set_access("notes", [("user", FRIEND)])
    app.db.set_access("links", [("user", OTHER)])
    ids = {a["id"] for a in c.get("/api/apps", headers=h).json()["apps"]}
    assert ids == {"todo", "notes"}
    owner_ids = {a["id"] for a in c.get("/api/apps", headers=login(app, OWNER)).json()["apps"]}
    assert {"todo", "notes", "links", "site", "calories"} <= owner_ids


def test_docs_are_private_per_user_and_need_access(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    a, b = login(app, FRIEND), login(app, OTHER)
    created = c.post("/api/docs/todo/tasks", headers=a, json={"title": "milk", "_evil": 1}).json()
    assert "_evil" not in created
    assert [t["title"] for t in c.get("/api/docs/todo/tasks", headers=a).json()["items"]] == ["milk"]
    assert c.get("/api/docs/todo/tasks", headers=b).json()["items"] == []
    assert c.delete(f"/api/docs/todo/tasks/{created['id']}", headers=b).json()["ok"] is False
    assert c.get("/api/docs/notes/pages", headers=a).status_code == 404       # no access to notes
    assert c.get("/api/docs/site/x", headers=a).status_code == 404            # not a doc app
    assert c.post("/api/docs/todo/tasks", headers={**a, "x-yanos": ""}, json={}).status_code == 403
    big = c.post("/api/docs/todo/tasks", headers=a, content=json.dumps({"x": "y" * 70000}))
    assert big.status_code == 413


def test_reminder_flag_resets_when_time_changes(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    h = login(app, FRIEND)
    t = c.post("/api/docs/todo/tasks", headers=h, json={"title": "x", "remind_at": 100}).json()
    app.db.put_doc("todo", FRIEND, "tasks", t["id"], json.dumps({"title": "x", "remind_at": 100, "reminded": True}))
    same = c.put(f"/api/docs/todo/tasks/{t['id']}", headers=h, json={"title": "y", "remind_at": 100, "reminded": False}).json()
    assert same["reminded"] is True
    moved = c.put(f"/api/docs/todo/tasks/{t['id']}", headers=h, json={"title": "y", "remind_at": 200, "reminded": True}).json()
    assert moved["reminded"] is False


def test_sso_to_admin_only_for_owner(yan):
    app, c = yan
    assert c.post("/api/sso", headers=login(app, FRIEND), json={"target": "admin"}).status_code == 404
    url = c.post("/api/sso", headers=login(app, OWNER), json={"target": "admin"}).json()["url"]
    assert url.startswith(f"https://{ADMIN}/_yanos/auth/sso?t=")
    token = url.split("t=")[1]
    r = c.get(f"https://{ADMIN}/_yanos/auth/sso?t={token}", follow_redirects=False)
    assert r.status_code == 302 and COOKIE in r.headers["set-cookie"]
    assert c.get(f"https://{ADMIN}/_yanos/auth/sso?t={token}", follow_redirects=False).status_code == 404  # one-time
    # a token minted for the admin host does not work on the launcher host
    url2 = c.post("/api/sso", headers=login(app, OWNER), json={"target": "admin"}).json()["url"]
    assert c.get(f"https://{APP}/_yanos/auth/sso?t={url2.split('t=')[1]}", follow_redirects=False).status_code == 404


def test_ai_keys_are_encrypted_and_never_returned(yan):
    app, c = yan
    app.db.set_access("ai", [("all", 0)])
    h = login(app, FRIEND)
    assert c.post("/api/ai/keys", headers=h, json={"provider": "gemini", "key": "AIzaSECRET-1234567890"}).json()["ok"]
    keys = c.get("/api/ai/keys", headers=h).json()["keys"]
    assert keys[0]["hint"] == "…7890" and "SECRET" not in json.dumps(keys)
    row = app.db.secret_blob(FRIEND, None)
    assert b"SECRET" not in row["ciphertext"]
    assert crypto.decrypt(MASTER, FRIEND, row["ciphertext"]) == "AIzaSECRET-1234567890"
    with pytest.raises(Exception):
        crypto.decrypt(MASTER, OTHER, row["ciphertext"])  # bound to its owner


def test_site_request_approval_and_public_page(yan):
    app, c = yan
    app.db.set_access("site", [("all", 0)])
    h = login(app, FRIEND, real_first="Ян", real_last="Жалткевич")
    r = c.post("/api/site/request", headers=h).json()
    assert r["site"]["slug"] == "yan-zhaltkevich" and r["site"]["status"] == "pending"
    assert any(m == "sendMessage" and p["chat_id"] == OWNER for m, p in app.bot.sent)  # owner asked
    host = "yan-zhaltkevich.example.test"
    c.post("/api/site/publish", headers=h)
    assert c.get(f"https://{host}/en/").status_code == 404          # not approved yet
    app.db.set_site_status("yan-zhaltkevich", "approved")
    page = c.get(f"https://{host}/en/", headers={"user-agent": "Mozilla/5.0"})
    assert page.status_code == 200 and "Ян Жалткевич" in page.text and 'application/ld+json' in page.text
    assert "default-src 'none'" in page.headers["content-security-policy"]
    assert c.get(f"https://{host}/", headers={"accept-language": "uk"}, follow_redirects=False).headers["location"] == "/uk/"
    assert "Ян Жалткевич" in c.get(f"https://{host}/llms.txt").text
    stats = c.get("/api/site/stats", headers=h).json()
    assert stats["days"][0]["views"] == 1 and stats["days"][0]["visitors"] == 1


def test_site_draft_is_sanitised(yan):
    app, c = yan
    app.db.set_access("site", [("all", 0)])
    h = login(app, FRIEND, real_first="Anna", real_last="Kowalska")
    c.post("/api/site/request", headers=h)
    evil = {"langs": ["en"], "blocks": [
        {"id": "x", "type": "hero", "data": {"en": {"name": "<script>alert(1)</script>", "photo": "javascript:alert(1)"}}},
        {"id": "y", "type": "yanos", "data": {"en": {"title": "owner only"}}},
        {"id": "z", "type": "nope", "data": {}}]}
    draft = c.put("/api/site/draft", headers=h, json=evil).json()["draft"]
    assert [b["type"] for b in draft["blocks"]] == ["hero"]
    assert draft["blocks"][0]["data"]["en"]["photo"] == ""
    html = sites.render_home(draft, "en", "https://x", [], "bot")
    assert "<script>alert" not in html and "&lt;script&gt;" in html


def test_slug_rules():
    assert sites.make_slug("Ян", "Жалткевич") == "yan-zhaltkevich"
    assert sites.make_slug("Łukasz", "Żółć") == "lukasz-zolc"
    assert sites.make_slug("Олена", "Шевченко") == "olena-shevchenko"
    assert not sites.slug_ok("app", set()) and not sites.slug_ok("yanos-x", set()) and not sites.slug_ok("hello", {"hello"})
    assert sites.safe_url("javascript:alert(1)") == "" and sites.safe_url("example.com") == "https://example.com"


def test_bot_join_flow_and_invite(yan):
    app, c = yan
    import asyncio
    bot = app.bot
    msg = lambda uid, text, lang="uk": {"update_id": 1, "message": {"from": {"id": uid, "first_name": "G", "language_code": lang},
                                                                    "chat": {"id": uid, "type": "private"}, "text": text}}
    asyncio.run(bot.handle(msg(500, "/start")))
    to_user = [p["text"] for m, p in bot.sent if m == "sendMessage" and p["chat_id"] == 500]
    assert len(to_user) == 1 and to_user[0].startswith("👋 Вашу заявку надіслано на перевірку.")
    assert "https://os.example.test/terms" in to_user[0]                  # link to the terms of use
    bot.sent.clear()
    asyncio.run(bot.handle(msg(500, "/start")))
    assert not [1 for m, p in bot.sent if p.get("chat_id") == 500]          # repeated /start: silence
    gid = app.db.create_group("Clients")
    app.db.create_invite("CODE123", gid, 1, 3600, OWNER)
    asyncio.run(bot.handle(msg(600, "/start inv_CODE123", "pl")))
    assert app.db.get_user(600)["status"] == "approved" and app.db.user_groups(600) == [gid]
    assert any(m == "setChatMenuButton" and p["chat_id"] == 600 for m, p in bot.sent)
    asyncio.run(bot.handle(msg(601, "/start inv_CODE123")))                  # used up
    assert app.db.get_user(601)["status"] == "pending"


def test_reminders_fire_once(yan):
    app, c = yan
    import asyncio
    app.db.touch_user({"id": FRIEND, "first_name": "F", "language_code": "ru"}, status="approved")
    app.db.put_doc("todo", FRIEND, "tasks", "t1", json.dumps({"title": "Купить хлеб", "remind_at": 1000}))
    app.db.put_doc("todo", FRIEND, "tasks", "t2", json.dumps({"title": "later", "remind_at": 99999}))
    assert asyncio.run(reminders.scan_once(app.db, app.bot, now=1060)) == 1
    assert asyncio.run(reminders.scan_once(app.db, app.bot, now=1120)) == 0
    texts = [p["text"] for m, p in app.bot.sent if m == "sendMessage"]
    assert texts == ["⏰ Задача: <b>Купить хлеб</b>"]


def test_group_chat_membership_messages_and_notifications(yan):
    app, c = yan
    app.db.set_access("chat", [("all", 0)])
    a, b, x = login(app, FRIEND), login(app, OTHER), login(app, 1003)
    cid = c.post("/api/chat", headers=a, json={"name": "Family"}).json()["id"]
    assert c.get(f"/api/chat/{cid}", headers=b).status_code == 404                  # hidden from non-members
    yid = app.db.ensure_yanos_id(OTHER)
    assert c.post(f"/api/chat/{cid}/members", headers=b, json={"yanos_id": yid}).status_code == 404  # not admin
    assert c.post(f"/api/chat/{cid}/members", headers=a, json={"yanos_id": "ZZZZZZ"}).status_code == 404
    assert c.post(f"/api/chat/{cid}/members", headers=a, json={"yanos_id": yid}).json()["invited"]
    assert c.get(f"/api/chat/{cid}", headers=b).status_code == 404                  # not in before saying yes
    assert c.get("/api/chat", headers=b).json()["invites"][0]["chat"] == cid
    assert c.post(f"/api/chat/invites/{cid}", headers=b, json={"accept": True}).json()["id"] == cid
    app.bot.sent.clear()
    assert c.post(f"/api/chat/{cid}/messages", headers=a, json={"text": "hi", "channel": "general"}).status_code == 200
    assert c.post(f"/api/chat/{cid}/messages", headers=a, json={"text": "again", "channel": "general"}).status_code == 200
    notes = [p for m, p in app.bot.sent if m == "sendMessage" and p["chat_id"] == OTHER]
    assert len(notes) == 1                                                         # throttled
    msgs = c.get(f"/api/chat/{cid}/messages?channel=general", headers=b).json()["messages"]
    assert [m["text"] for m in msgs] == ["hi", "again"] and not msgs[0]["mine"]
    assert c.get(f"/api/chat/{cid}/messages", headers=x).status_code == 404
    assert c.post(f"/api/chat/{cid}/messages", headers=b, json={"text": "x", "channel": "nope"}).status_code == 400
    assert c.get("/api/chat", headers=b).json()["chats"][0]["unread"] == 0


def test_upload_folders_and_music_folder(yan):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    app.db.set_access("music", [("all", 0)])
    h = login(app, FRIEND)
    app.bot.enabled = True

    async def fake_upload(chat_id, kind, name, content, mime):
        field = "audio" if kind == "music" else "document"
        return {field: {"file_id": f"F-{name}", "file_unique_id": "U", "file_size": len(content), "mime_type": mime}}
    app.bot.upload = fake_upload
    r = c.post("/api/files?kind=drive&name=a.txt&folder=Docs/2026/", headers={**h, "content-type": "text/plain"}, content=b"hello")
    assert r.status_code == 200 and r.json()["folder"] == "Docs/2026" and r.json()["created_at"]   # the upload hang
    song = c.post("/api/files?kind=drive&name=s.mp3", headers={**h, "content-type": "audio/mpeg"}, content=b"ID3").json()
    note = c.post("/api/files?kind=drive&name=n.txt", headers={**h, "content-type": "text/plain"}, content=b"x").json()
    # move the folder: Docs -> Archive/Docs
    assert c.post("/api/folders/rename", headers=h, json={"old": "Docs", "new": "Archive/Docs"}).json()["ok"]
    assert {f["folder"] for f in c.get("/api/files?kind=drive", headers=h).json()["items"]} == {"Archive/Docs/2026", ""}
    # delete Archive -> its contents go to the root level
    assert c.post("/api/folders/rename", headers=h, json={"old": "Archive", "new": ""}).json()["ok"]
    assert "Docs/2026" in {f["folder"] for f in c.get("/api/files?kind=drive", headers=h).json()["items"]}
    # an audio file moves into the Music folder; a text file cannot
    c.patch(f"/api/files/{song['id']}", headers=h, json={"kind": "music", "folder": ""})
    c.patch(f"/api/files/{note['id']}", headers=h, json={"kind": "music"})
    assert [f["name"] for f in c.get("/api/files?kind=music", headers=h).json()["items"]] == ["s.mp3"]
    # other users never see these files
    assert c.get(f"/api/files/{song['id']}/content", headers=login(app, OTHER)).status_code == 404


def test_storage_channel_is_set_only_by_owner(yan):
    app, c = yan
    import asyncio
    upd = lambda frm, status: {"update_id": 9, "my_chat_member": {"chat": {"id": -100123, "type": "channel", "title": "Store"},
                                                                  "from": {"id": frm}, "new_chat_member": {"status": status}}}
    asyncio.run(app.bot.handle(upd(FRIEND, "administrator")))
    assert app.bot.storage_chat is None
    asyncio.run(app.bot.handle(upd(OWNER, "administrator")))
    assert app.bot.storage_chat == -100123
    asyncio.run(app.bot.handle(upd(OWNER, "left")))
    assert app.bot.storage_chat is None


def test_launcher_assets_are_never_stale(yan):
    """Telegram's WebView caches hard: the page must point at versioned assets that always revalidate."""
    app, c = yan
    page = c.get("/", headers=login(app, FRIEND))
    assert page.headers["cache-control"] == "no-store" and "__V__" not in page.text and "core.js?v=" in page.text
    assert c.get("/static/core.js").headers["cache-control"] == "no-cache"
    assert c.get("/_yanos/tg.css").headers["cache-control"] == "no-cache"
    assert "splash-out" in page.text  # the splash hides itself even without JS
    # body must not carry data-v: dialogs find their own buttons by [data-v] (a clash broke every Save button)
    assert "<body data-v" not in page.text
    gate = c.get("/", headers={"accept": "text/html"})
    assert "__V__" not in gate.text and "logo.svg?v=" in gate.text



def test_terms_page_is_public_english(yan):
    app, c = yan
    r = c.get("/terms")
    assert r.status_code == 200 and "Support mode" in r.text and "MIT License" in r.text and "__V__" not in r.text


def test_support_request_reaches_owner_and_reply_comes_back(yan):
    app, c = yan
    import asyncio
    h = login(app, FRIEND)
    app.bot.enabled = True
    sent = []

    async def fake_api(method, **params):
        sent.append((method, params))
        return {"message_id": 777}
    app.bot.api = fake_api
    assert c.post("/api/support", headers=h, json={"text": "Help, my files!"}).json()["ok"]
    assert sent[0][1]["chat_id"] == OWNER and "Help, my files!" in sent[0][1]["text"]
    reply = {"update_id": 5, "message": {"from": {"id": OWNER, "first_name": "O"}, "chat": {"id": OWNER, "type": "private"},
                                         "text": "Done, check again", "message_id": 900, "reply_to_message": {"message_id": 777}}}
    asyncio.run(app.bot.handle(reply))
    to_user = [p["text"] for m, p in sent if m == "sendMessage" and p["chat_id"] == FRIEND]
    assert to_user and "Done, check again" in to_user[0]


def test_prefs_are_open_to_every_approved_user(yan):
    app, c = yan
    h = login(app, FRIEND)                                   # no app access at all
    assert c.put("/api/docs/prefs/ui/ui", headers=h, json={"theme": "dark", "tabs": ["todo"]}).status_code == 200
    assert c.get("/api/docs/prefs/ui", headers=h).json()["items"][0]["theme"] == "dark"
    assert c.get("/api/docs/prefs/ui", headers=login(app, OTHER)).json()["items"] == []


def test_calendar_feed_is_secret_and_rotates(yan):
    app, c = yan
    app.db.set_access("calendar", [("all", 0)])
    h = login(app, FRIEND)
    c.post("/api/docs/calendar/events", headers=h, json={"title": "Dentist, 2nd floor", "date": "2026-10-12", "time": "18:30", "end": "19:00"})
    c.post("/api/docs/calendar/events", headers=h, json={"title": "Birthday", "date": "2026-11-03"})
    url = c.post("/api/calendar/feed", headers=h, json={}).json()["url"]
    path = url.split("os.example.test")[1]
    ics = c.get(path)                                   # public: no session needed
    assert ics.status_code == 200 and ics.headers["content-type"].startswith("text/calendar")
    assert r"SUMMARY:Dentist\, 2nd floor" in ics.text and "DTSTART:20261012T183000" in ics.text
    assert "DTSTART;VALUE=DATE:20261103" in ics.text and "DTEND;VALUE=DATE:20261104" in ics.text
    new = c.post("/api/calendar/feed", headers=h, json={"rotate": True}).json()["url"]
    assert new != url and c.get(path).status_code == 404 and c.get("/cal/nope.ics").status_code == 404
