"""Manga / comics books, voice messages, mail notifications for every new letter, assistant mail tools and token usage."""
import asyncio
import datetime as dt
import io
import json
import zipfile

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import ai, assistant, books, crypto, mail

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 40


def _cbz(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return buf.getvalue()


def test_comic_archive_becomes_a_picture_book():
    pages = {f"p{i}.png": PNG for i in range(1, 46)}
    info = b"<ComicInfo><Title>Volume 1</Title><Writer>Author</Writer><LanguageISO>ja</LanguageISO></ComicInfo>"
    b = books.parse("one.cbz", _cbz({**pages, "ComicInfo.xml": info}))
    assert b.format == "comic" and b.title == "Volume 1" and b.author == "Author" and b.lang == "ja"
    assert [c["n"] for c in b.meta()["chapters"]] == [40, 5]                     # parts of 40 pages, counted in pages
    first = b.chapters[0]["html"]
    assert first.count('<figure class="cpage">') == 40 and b.cover == "1.png"
    # natural order: p2 comes before p10, not after p1x
    keys = [k for k in b.images]
    assert first.index(f'img:{keys[1]}"') < first.index(f'img:{keys[9]}"')
    # folders are chapters (volumes), in natural order
    b2 = books.parse("set.zip", _cbz({"Ch 10/1.jpg": PNG, "Ch 2/1.jpg": PNG, "Ch 2/2.jpg": PNG}))
    assert [c["title"] for c in b2.chapters] == ["Ch 2", "Ch 10"] and b2.meta()["chapters"][0]["n"] == 2
    data = books.bundle(b2)
    assert json.loads(zipfile.ZipFile(io.BytesIO(data)).read("book.json"))["format"] == "comic"


def test_voice_message_in_a_chat(yan):
    app, c = yan
    for u in (A, B):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])
    ha, hb = login(app, A), login(app, B)

    async def upload(chat_id, kind, name, content, mime):
        return {"message_id": 1, "document": {"file_id": "TGV", "file_unique_id": "u", "file_name": name, "file_size": len(content), "mime_type": mime}}
    sent = []

    async def send_get(chat_id, text, **kw):
        sent.append(text)
        return 9
    app.bot.upload, app.bot.send_get = upload, send_get
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    r = c.post(f"/api/chat/{cid}/upload?name=voice.webm&voice=1&dur=7.4", headers={**ha, "content-type": "audio/webm"}, content=b"OggS" * 10)
    assert r.status_code == 200
    m = c.get(f"/api/chat/{cid}/messages", headers=hb).json()["messages"][-1]
    assert m["attach"]["t"] == "voice" and m["attach"]["dur"] == 7 and m["attach"]["mime"] == "audio/webm"
    assert sent and "voice" in sent[-1].lower()                                      # the notification says what it is
    # "voice=1" on something that is not audio is an ordinary file
    c.post(f"/api/chat/{cid}/upload?name=x.exe&voice=1", headers={**ha, "content-type": "application/octet-stream"}, content=b"MZ")
    assert c.get(f"/api/chat/{cid}/messages", headers=hb).json()["messages"][-1]["attach"]["t"] == "file"


class _M:
    """A tiny stand-in for an IMAP connection: INBOX holds uids 1..5, 4 is already read."""
    def uid(self, cmd, *a):
        return "OK", [b"1 2 3 4 5"]


def test_every_new_letter_is_announced(yan, monkeypatch):
    monkeypatch.setattr(mail, "select", lambda m, f, readonly=True: 5)
    monkeypatch.setattr(mail, "search", lambda m, q="", unread=False: [5, 3] if unread else [5, 4, 3, 2, 1])
    monkeypatch.setattr(mail, "headers", lambda m, uids: [{"uid": u, "from": "Shop", "from_email": "me@wp.pl" if u == 5 else "shop@x.com",
                                                          "subject": f"s{u}", "seen": u == 4, "date": 0} for u in sorted(uids, reverse=True)])
    monkeypatch.setattr(mail, "headers_seq", lambda m, lo, hi: mail.headers(m, list(range(max(1, lo), hi + 1))))
    res = mail.poll(_M(), 3)
    assert [x["uid"] for x in res["new"]] == [5, 4]                # 4 was read in another app — still a new letter
    app, c = yan
    app.db.touch_user({"id": A, "first_name": "A"}, status="approved")
    app.db.put_mail_account("acc1", A, {"email": "me@wp.pl", "notify": True, "last_uid": 3, "imap_host": "imap.wp.pl"}, crypto.encrypt(app.cfg.master_key, A, "pw"))
    box = app.launcher.mail
    monkeypatch.setattr(box.pool, "run", lambda key, acc, pw, fn: res)
    got = []

    async def notify_user(uid, text, **kw):
        got.append(text)
        return None
    app.bot.notify_user = notify_user
    asyncio.run(box.check_account({"id": "acc1", "owner": A}))
    assert len(got) == 1 and "s4" in got[0]                         # the copy of a letter the user sent themselves is skipped


def test_assistant_mail_tools_stay_in_own_mailboxes(yan, monkeypatch):
    app, c = yan
    for a in ("assistant", "mail"):
        app.db.set_access(a, [("all", 0)])
    app.db.put_mail_account("accA", A, {"email": "a@wp.pl", "imap_host": "imap.wp.pl"}, crypto.encrypt(app.cfg.master_key, A, "pw"))
    used, moved = [], []
    monkeypatch.setattr(app.launcher.mail.pool, "run", lambda key, acc, pw, fn: (used.append((key, pw)), fn(object()))[1])
    monkeypatch.setattr(mail, "folders", lambda m: [{"name": "INBOX", "role": "inbox"}, {"name": "Archiwum", "role": "archive"}, {"name": "Kosz", "role": "trash"}])
    monkeypatch.setattr(mail, "select", lambda m, f, readonly=True: 2)
    monkeypatch.setattr(mail, "search", lambda m, q="", unread=False: [2, 1])
    monkeypatch.setattr(mail, "headers", lambda m, uids: [{"uid": u, "from": "Shop", "from_email": "s@x.com", "subject": "Sale", "date": 0, "seen": False, "flagged": False} for u in uids])
    monkeypatch.setattr(mail, "move", lambda m, f, uids, dest: moved.append((f, uids, dest)))
    tools = assistant.Tools(app.db, A, lambda a: True, dt.date(2026, 10, 10), app.launcher.mail)
    out = asyncio.run(tools.arun("mail_list", {"unread": True}))
    assert out["account"] == "a@wp.pl" and [x["uid"] for x in out["letters"]] == [2, 1] and used[-1] == ("accA", "pw")
    assert asyncio.run(tools.arun("mail_move", {"uids": [2], "to": "archive"})) == {"ok": True}
    assert moved == [("INBOX", [2], "Archiwum")] and tools.changed
    assert "error" in asyncio.run(tools.arun("mail_move", {"uids": [1], "to": "spam-folder-that-does-not-exist-role", "folder": "junk"}))
    # B has no mailbox: the tool says so and never touches A's account
    tb = assistant.Tools(app.db, B, lambda a: True, dt.date(2026, 10, 10), app.launcher.mail)
    n = len(used)
    assert "no mailbox" in asyncio.run(tb.arun("mail_list", {"account": "a@wp.pl"}))["error"] and len(used) == n
    # the endpoint reports how many tokens the conversation takes
    calls = []

    async def fake_ai(uid, name, system, messages, json_mode=False, max_tokens=1500):
        calls.append(uid)
        return '{"tool": "mail_list", "args": {}}' if len(calls) == 1 else '{"reply": "2 letters from Shop"}'
    app.launcher._call_ai = fake_ai
    r = c.post("/api/assistant/chat", headers=login(app, A), json={"messages": [{"role": "user", "text": "sort my mail"}]})
    assert r.status_code == 200 and r.json()["steps"] == ["mail_list"] and r.json()["usage"]["ctx"] > 0


def test_token_usage_is_counted_per_task():
    async def go():
        u = ai.track()
        ai._count(1200, 80)
        ai._count(1500, 40)
        return u
    u = asyncio.run(go())
    assert u == {"in": 1500, "out": 120, "spent": 2820, "calls": 2}
    ai._count(5, 5)                                                   # outside a tracked task nothing breaks
