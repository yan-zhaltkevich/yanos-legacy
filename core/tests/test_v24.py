"""Previews made on the Pi, uploads that wait for Telegram, and the assistant's photo / empty answers."""
import asyncio
import io
import json

from PIL import Image

from test_v8 import A, login, yan  # noqa: F401  (fixture)
from yanos_core import assistant


def test_small_previews(yan):
    app, c = yan
    h = login(app, A)
    buf = io.BytesIO()
    Image.new("RGB", (2400, 1600), (200, 120, 40)).save(buf, "JPEG", quality=90)
    app.db.add_file({"id": "ph1", "owner": A, "kind": "drive", "name": "a.jpg", "size": len(buf.getvalue()), "mime": "image/jpeg", "folder": "Photos", "tg_file_id": "x"})
    p = app.launcher.cache._path("ph1")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(buf.getvalue())
    r = c.get("/api/files/ph1/thumb", headers=h)
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    im = Image.open(io.BytesIO(r.content))
    assert max(im.size) <= 360 and len(r.content) < len(buf.getvalue()) / 5
    assert c.get("/api/files/ph1/thumb", headers=login(app, 1009)).status_code == 404     # not someone else's


def test_upload_waits_when_telegram_says_so(yan, monkeypatch):
    app, _ = yan
    bot = app.launcher.bot
    calls = []

    class R:
        def __init__(self, d): self.d = d
        def json(self): return self.d

    async def post(method, **kw):
        calls.append(method)
        if len(calls) == 1:
            return R({"ok": False, "error_code": 429, "description": "Too Many Requests", "parameters": {"retry_after": 0}})
        return R({"ok": True, "result": {"message_id": 5}})
    monkeypatch.setattr(bot.client, "post", post)
    out = asyncio.run(bot.upload(A, "drive", "a.jpg", b"x", "image/jpeg"))
    assert out == {"message_id": 5} and len(calls) == 2


def test_assistant_finishes_and_takes_a_photo(yan, monkeypatch):
    app, c = yan
    h = login(app, A)
    app.db.set_access("assistant", [("all", 0)])
    seen = []

    async def fake(uid, name, system, messages, json_mode=False, max_tokens=1500):
        seen.append(messages)
        return json.dumps({"tool": "list_tasks", "args": {}})          # never stops using tools
    monkeypatch.setattr(app.launcher, "_call_ai", fake)
    r = c.post("/api/assistant/chat", headers=h, json={"messages": [{"role": "user", "text": "what is this?", "image": "QUJD", "mime": "image/jpeg"}]})
    assert r.status_code == 200
    body = r.json()
    assert body["reply"] == "" and body["usage"]["ctx"] > 0
    assert seen[0][0].get("image") == "QUJD"
    assert len(seen) == assistant.STEPS + 1                              # the last call asks for an answer only


def test_bell_keeps_notices_until_seen(yan):
    app, c = yan
    from test_v8 import B
    for u in (A, B):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
    ha, hb = login(app, A), login(app, B)
    app.db._q("DELETE FROM notices")                     # on the Pi the tests run inside a release folder: start clean
    app.launcher.notices.add(0, "update", {"v": "2026.10.11 10:00"})
    app.launcher.notices.add(A, "album_invite", {"name": "B", "album": "Trip"}, "/#/a/gallery/albums")
    r = c.get("/api/notices", headers=ha).json()
    assert r["unread"] == 2 and {i["kind"] for i in r["items"]} == {"update", "album_invite"}
    assert c.get("/api/notices", headers=hb).json()["unread"] == 1              # only the release is for everyone
    c.post("/api/notices/read", headers=ha, json={"ids": [r["items"][0]["id"]]})
    assert c.get("/api/notices", headers=ha).json()["unread"] == 1
    c.post("/api/notices/read", headers=ha, json={"all": True})
    assert c.get("/api/notices", headers=ha).json()["unread"] == 0
    assert c.get("/api/notices", headers=hb).json()["unread"] == 1              # reading is per person
