"""Personal chats, attachments and replies from Telegram; Storage+ (big files in parts); apps without a server."""
import asyncio
import io
import json
import zipfile

from test_v8 import A, B, OWNER, login, yan  # noqa: F401  (fixture)

C = 1003


def _users(app):
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])


def test_personal_chat_attachments_and_privacy(yan, tmp_path):
    app, c = yan
    _users(app)
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    sent = []

    async def upload(chat_id, kind, name, content, mime):
        return {"message_id": 1, "document": {"file_id": "TGFILE", "file_unique_id": "u", "file_name": name, "file_size": len(content), "mime_type": mime}}

    async def send_get(chat_id, text, **kw):
        sent.append((chat_id, text))
        return 500 + len(sent)
    app.bot.upload, app.bot.send_get = upload, send_get
    yid_b = app.db.get_user(B)["yanos_id"]
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": yid_b}).json()["id"]
    assert c.post("/api/chat/dm", headers=hb, json={"yanos_id": app.db.get_user(A)["yanos_id"]}).json()["id"] == cid   # the same chat
    # C shares no chat with A: can not open a chat by tg_id, can not read A and B's chat
    assert c.post("/api/chat/dm", headers=hc, json={"tg_id": A}).status_code == 404
    assert c.get(f"/api/chat/{cid}/messages", headers=hc).status_code == 404
    c.post(f"/api/chat/{cid}/messages", headers=ha, json={"text": "hi B"})
    assert sent and sent[-1][0] == B and "hi B" in sent[-1][1]          # a personal message reaches Telegram at once
    r = c.post(f"/api/chat/{cid}/upload?name=pic.png", headers={**ha, "content-type": "image/png"}, content=b"\x89PNG")
    assert r.status_code == 200
    msgs = c.get(f"/api/chat/{cid}/messages", headers=hb).json()["messages"]
    assert msgs[-1]["attach"]["t"] == "image" and "fid" not in json.dumps(msgs) and "TGFILE" not in json.dumps(msgs)
    mid = msgs[-1]["id"]
    assert c.get(f"/api/chat/{cid}/file/{mid}", headers=hc).status_code == 404
    assert c.post(f"/api/chat/{cid}/messages/{mid}/save", headers=hc, json={"to": "drive"}).status_code == 404
    assert c.post(f"/api/chat/{cid}/messages/{mid}/save", headers=hb, json={"to": "drive"}).status_code == 200
    assert app.db.files(B, "drive")[0]["tg_file_id"] == "TGFILE"
    listed = c.get("/api/chat", headers=hb).json()["chats"][0]
    assert listed["kind"] == "dm" and listed["title"] == "U1001" and listed["unread"] == 0
    # B answers the Telegram notification with Reply -> the text lands in the chat as B
    ref = json.loads(app.db.kv_get(f"reply:{B}:{500 + len(sent)}") or app.db.kv_get(f"reply:{B}:501"))
    assert asyncio.run(app.launcher.chat.on_reply(app.db.get_user(B), "hello from Telegram", ref))
    assert c.get(f"/api/chat/{cid}/messages", headers=ha).json()["messages"][-1]["text"] == "hello from Telegram"
    assert not asyncio.run(app.launcher.chat.on_reply(app.db.get_user(C), "intruder", ref))   # not a member
    # only own messages can be deleted
    c.delete(f"/api/chat/{cid}/messages/{mid}", headers=hb)
    assert any(m["id"] == mid for m in c.get(f"/api/chat/{cid}/messages", headers=ha).json()["messages"])


def test_bot_routes_replies_to_hooks(yan):
    app, c = yan
    _users(app)
    got, sent = [], []

    async def hook(user, text, ref):
        got.append((user["tg_id"], text, ref))
        return True

    async def send(chat_id, text, **kw):
        sent.append(text)
    app.bot.reply_hooks[:] = [hook]
    app.bot.send = send
    app.db.kv_set(f"reply:{A}:77", json.dumps({"t": "chat", "chat": "x"}))
    msg = {"message_id": 9, "from": {"id": A, "first_name": "U"}, "chat": {"id": A, "type": "private"}, "text": "answer", "reply_to_message": {"message_id": 77}}
    asyncio.run(app.bot.handle({"update_id": 1, "message": msg}))
    assert got == [(A, "answer", {"t": "chat", "chat": "x"})] and sent


def test_storage_plus_parts(yan, tmp_path):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    h = login(app, A)
    from yanos_core import launcher as L
    L.PART = 10                                          # tiny parts for the test
    assert c.post("/api/files/big", headers=h, json={"name": "big.bin", "size": 25}).status_code == 403   # needs Storage+
    app.db.set_access("storage", [("user", A)])
    parts = {}

    async def upload(chat_id, kind, name, content, mime):
        parts[name] = content
        return {"message_id": 1, "document": {"file_id": f"P{len(parts)}", "file_name": name}}
    app.bot.upload = upload
    try:
        s = c.post("/api/files/big", headers=h, json={"name": "big.bin", "size": 25}).json()
        assert s["parts"] == 3
        assert c.put(f"/api/files/big/{s['id']}/0", headers=h, content=b"x" * 9).status_code == 400      # wrong size
        for n, chunk in enumerate([b"a" * 10, b"b" * 10, b"c" * 5]):
            assert c.put(f"/api/files/big/{s['id']}/{n}", headers=h, content=chunk).status_code == 200
        assert c.put(f"/api/files/big/{s['id']}/0", headers=login(app, B), content=b"a" * 10).status_code == 404   # not B's upload
        f = c.post(f"/api/files/big/{s['id']}/done", headers=h, json={}).json()
        assert f["size"] == 25 and f["meta"]["parts"] == ["P1", "P2", "P3"]
        assert c.post(f"/api/files/{f['id']}/send", headers=h).json() == {"ok": False, "error": "too_big"}
    finally:
        L.PART = 19 * 1024 * 1024


def _zip(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return buf.getvalue()


def test_static_app_install_serve_and_sdk(yan):
    app, c = yan
    from yanos_core.staticapps import AppError, StaticApps
    st = StaticApps(app.cfg, app.db)
    for bad, code in ((b"not a zip", "bad_zip"), (_zip({"a.txt": "x"}), "no_index"), (_zip({"index.html": "x", "../evil.js": "x"}), "bad_path")):
        try:
            st.install(bad)
            raise AssertionError("should fail")
        except AppError as e:
            assert str(e) == code
    info = st.install(_zip({"game/index.html": "<h1>Mines</h1>", "game/yanos.json": json.dumps({"id": "mines", "title": {"en": "Mines", "ru": "Сапёр"}, "icon": "💣"}),
                            "game/js/app.js": "1"}))
    assert info["id"] == "x.mines" and info["url"] == "https://play-mines.example.test/"
    host = "play-mines.example.test"
    assert c.get("/", headers={"host": host}).status_code == 403                    # no pass: only people with access get in
    ha, hb = login(app, A), login(app, B)
    assert c.post("/api/sdk/x.mines/ticket", headers=ha).status_code == 404          # A may not use it yet
    app.db.set_access("x.mines", [("user", A)])
    t = c.post("/api/sdk/x.mines/ticket", headers=ha).json()["t"]
    r = c.get(f"/?t={t}", headers={"host": host}, follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == "/"
    seat = {"host": host, "cookie": f"yanos_play={r.cookies['yanos_play']}"}
    c.cookies.clear()
    r = c.get("/", headers=seat)
    assert r.status_code == 200 and "Mines" in r.text and "frame-ancestors https://os.example.test" in r.headers["content-security-policy"]
    assert c.get("/js/app.js", headers=seat).text == "1"
    assert c.get("/../../yanos.db", headers=seat).status_code in (403, 404)
    assert "YanOS" in c.get("/_yanos/sdk.js", headers={"host": host}).text
    assert c.get(f"/?t={t}", headers={"host": "play-other.example.test"}).status_code == 404
    app.db.set_access("x.mines", [])                                               # access taken away: the next page open is refused
    assert c.get("/", headers=seat).status_code == 403
    # the SDK: saves and scores per person, only for people who may use the app
    assert c.put("/api/sdk/x.mines/storage/save", headers=ha, content=b'{"level": 2}').status_code == 404
    app.db.set_access("x.mines", [("all", 0)])
    assert c.put("/api/sdk/x.mines/storage/save", headers=ha, content=b'{"level": 2}').status_code == 200
    assert c.get("/api/sdk/x.mines/storage/save", headers=ha).json() == {"value": {"level": 2}}
    assert c.get("/api/sdk/x.mines/storage/save", headers=hb).json() == {"value": None}
    c.post("/api/sdk/x.mines/scores/easy", headers=ha, json={"score": 50, "lower": True})
    assert c.post("/api/sdk/x.mines/scores/easy", headers=ha, json={"score": 70, "lower": True}).json() == {"best": 50}
    c.post("/api/sdk/x.mines/scores/easy", headers=hb, json={"score": 40, "lower": True})
    top = c.get("/api/sdk/x.mines/scores/easy?lower=1", headers=ha).json()["top"]
    assert [t["score"] for t in top] == [40, 50] and top[1]["me"]
    assert c.get("/api/sdk/todo/storage/x", headers=ha).status_code == 404          # only apps without a server
    apps = {a["id"]: a for a in c.get("/api/apps", headers=ha).json()["apps"]}
    assert apps["x.mines"]["kind"] == "static" and apps["x.mines"]["title"] == "Mines"
    # a new version keeps the address and the players' data
    v2 = st.install(_zip({"index.html": "<h1>Mines 2</h1>"}), "x.mines")
    assert v2["slug"] == "mines" and "Mines 2" in c.get("/", headers=seat).text
    assert c.get("/api/sdk/x.mines/storage/save", headers=ha).json() == {"value": {"level": 2}}
