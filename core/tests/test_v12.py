"""Web Push encryption and notification modes, bot upload mode, protected file meta, app versions and icons."""
import asyncio
import io
import json
import zipfile

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import push


def test_push_message_decrypts_like_a_browser():
    ua = ec.generate_private_key(ec.SECP256R1())
    ua_pub = ua.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth = b"0123456789abcdef"
    body = push.encrypt(b'{"title":"Hi"}', push.b64u(ua_pub), push.b64u(auth))
    salt, idlen = body[:16], body[20]
    as_pub, ct = body[21:21 + idlen], body[21 + idlen:]
    shared = ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
    ikm = HKDF(hashes.SHA256(), 32, salt=auth, info=b"WebPush: info\x00" + ua_pub + as_pub).derive(shared)
    cek = HKDF(hashes.SHA256(), 16, salt=salt, info=b"Content-Encoding: aes128gcm\x00").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt=salt, info=b"Content-Encoding: nonce\x00").derive(ikm)
    assert AESGCM(cek).decrypt(nonce, ct, None) == b'{"title":"Hi"}\x02'
    hdr = push.vapid_header(b"k" * 32, "https://fcm.googleapis.com/fcm/send/abc", "https://os.example.test")
    assert hdr.startswith("vapid t=") and push.public_key(b"k" * 32) in hdr
    assert push.endpoint_ok("https://fcm.googleapis.com/x") and push.endpoint_ok("https://web.push.apple.com/x")
    assert not push.endpoint_ok("https://127.0.0.1/x") and not push.endpoint_ok("http://fcm.googleapis.com/x") and not push.endpoint_ok("https://evil.com/fcm.googleapis.com")


def test_notification_modes(yan):
    app, c = yan
    h = login(app, A)
    tg, dev = [], []

    async def send_get(chat_id, text, **kw):
        tg.append(text)
        return 1
    app.bot.send_get = send_get
    app.bot.push.later = lambda uid, title, body, url="/": dev.append((uid, title, body, url))
    assert c.post("/api/push/subscribe", headers=h, json={"endpoint": "https://evil.example/x", "keys": {"p256dh": "a", "auth": "b"}}).status_code == 400
    c.post("/api/push/subscribe", headers=h, json={"endpoint": "https://fcm.googleapis.com/fcm/send/1", "keys": {"p256dh": "a", "auth": "b"}})
    asyncio.run(app.bot.notify_user(A, "<b>Ann</b>: hi\n\nReply hint", title="Ann", url="/#/a/chat/1"))
    assert tg and not dev                                                          # default: Telegram only
    c.put("/api/push/mode", headers=h, json={"mode": "push"})
    assert asyncio.run(app.bot.notify_user(A, "<b>Ann</b>: hi\n\nReply hint", title="Ann")) is None
    assert dev[-1][1:3] == ("Ann", "Ann: hi") and len(tg) == 1                    # device only, the hint is not in the push
    c.put("/api/push/mode", headers=h, json={"mode": "both"})
    asyncio.run(app.bot.notify_user(A, "x", title="t"))
    assert len(tg) == 2 and len(dev) == 2
    assert c.get("/api/push", headers=h).json()["devices"] == 1
    assert c.get("/sw.js").headers["service-worker-allowed"] == "/"


def test_bot_upload_mode(yan):
    app, c = yan
    app.db.touch_user({"id": A, "first_name": "A"}, status="approved")
    sent, deleted = [], []

    async def api(method, **p):
        if method == "deleteMessage":
            deleted.append(p["message_id"])
        if method in ("sendMessage",):
            sent.append(p.get("text"))
            return {"message_id": 700 + len(sent)}
        return {}
    app.bot.api = api
    um = app.bot.upload_mode
    asyncio.run(um.start(app.db.get_user(A)))
    assert "Drive+" in sent[-1] or "Диск+" in sent[-1] or "Dysk+" in sent[-1]       # needs Drive+
    app.db.set_access("storage", [("user", A)])
    asyncio.run(um.start(app.db.get_user(A)))
    opts = json.loads(app.db.kv_get(f"umopts:{A}"))["opts"]
    i = next(n for n, o in enumerate(opts) if o[0] == "Videos")
    asyncio.run(um.choose(A, f"um:{i}", {"message_id": 702}))
    msg = {"message_id": 50, "from": {"id": A}, "chat": {"id": A, "type": "private"},
           "video": {"file_id": "V1", "file_unique_id": "u1", "file_name": "clip.mp4", "file_size": 5_000_000, "mime_type": "video/mp4"}}
    big = {**msg, "message_id": 51, "document": {"file_id": "D1", "file_unique_id": "u2", "file_name": "film.mkv", "file_size": 900_000_000}}
    big.pop("video")
    asyncio.run(app.bot.on_file(app.db.get_user(A), msg))
    asyncio.run(app.bot.on_file(app.db.get_user(A), big))
    files = {f["name"]: f for f in app.db.files(A, "drive")}
    assert files["clip.mp4"]["folder"] == "Videos" and "inbox" not in files["clip.mp4"]["meta"]
    assert json.loads(files["film.mkv"]["meta"]).get("tg_only") == 1
    asyncio.run(um.finish(A))
    assert {50, 51, 702} <= set(deleted) and ("2" in sent[-1])
    h = login(app, A)
    assert c.get(f"/api/files/{files['film.mkv']['id']}/content", headers=h).status_code == 409


def test_file_meta_keeps_protected_keys(yan):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    h = login(app, A)
    app.db.add_file({"id": "f1", "owner": A, "kind": "drive", "name": "a.bin", "size": 1, "tg_file_id": "x", "meta": json.dumps({"parts": ["P1", "P2"], "thumb": "t"})})
    c.patch("/api/files/f1", headers=h, json={"meta": {"tags": ["t1"], "title": "x"}})
    meta = json.loads(app.db.file("f1")["meta"])
    assert meta["parts"] == ["P1", "P2"] and meta["tags"] == ["t1"] and meta["title"] == "x"


def _zip(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return buf.getvalue()


def test_app_versions_rollback_and_icon(yan):
    app, c = yan
    from yanos_core.staticapps import StaticApps
    st = StaticApps(app.cfg, app.db)
    v1 = st.install(_zip({"index.html": "v1", "yanos.json": json.dumps({"id": "spider", "version": "1.0"}), "icon.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>"}))
    assert v1["icon_file"] == "_icon.svg"
    assert c.get("/_yanos/app-icon/x.spider").status_code == 200
    v2 = st.install(_zip({"index.html": "v2"}), "x.spider")
    assert len(v2["versions"]) == 2 and v2["icon_file"] == "_icon.svg"
    st.rollback("x.spider", v1["version"])
    assert next(a for a in app.db.custom_apps() if a["id"] == "x.spider")["version"] == v1["version"]
    st.set_icon("x.spider", b"\x89PNG", "image/png")
    assert next(a for a in app.db.custom_apps() if a["id"] == "x.spider")["icon_file"] == "_icon.png"
    h = login(app, A)
    app.db.set_access("x.spider", [("all", 0)])
    a = next(x for x in c.get("/api/apps", headers=h).json()["apps"] if x["id"] == "x.spider")
    assert a["icon_url"].startswith("/_yanos/app-icon/x.spider")
