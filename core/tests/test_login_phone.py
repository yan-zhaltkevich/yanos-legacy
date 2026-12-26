"""Login without Telegram on the device: a QR code, and "send the request to my phone" with number matching."""
import asyncio

from test_app import ADMIN, OWNER, upstream, yan  # noqa: F401 — fixtures
from yanos_core import qr
from yanos_core.auth import COOKIE


def _send_capture(app):
    sent = []

    async def fake_send(uid, text, **kw):
        sent.append((uid, text, kw))
    app.bot.send = fake_send
    return sent


def _press(app, uid, data):
    async def go():
        async def nothing(*a, **k):
            return {}
        app.bot.api = nothing
        await app.bot.on_callback({"id": "1", "from": {"id": uid}, "data": data, "message": {"chat": {"id": uid}, "message_id": 1}})
    asyncio.run(go())


def test_start_gives_a_qr_code_of_the_link(yan):
    app, c = yan
    s = c.post(f"https://{ADMIN}/_yanos/auth/start").json()
    assert s["qr"].startswith("<svg") and s["push"] is True
    m = qr.matrix(s["link"])
    assert len(m) in (33, 37, 41) and all(m[r][c] for r, c in ((0, 0), (0, 6), (6, 0), (6, 6)))   # a finder in the corner


def test_push_and_number_matching(yan):
    app, c = yan
    sent = _send_capture(app)
    app.db.touch_user({"id": OWNER, "first_name": "Ян", "username": "YanDev"}, status="approved")
    app.db.touch_user({"id": 77, "first_name": "P", "username": "pending_one"}, status="pending")
    base = f"https://{ADMIN}/_yanos/auth"
    s = c.post(f"{base}/start").json()
    # unknown and not approved people: the same answer, nothing is sent
    for who in ("nobody_here", "pending_one", "x"):
        assert c.post(f"{base}/push", json={"code": s["code"], "secret": s["secret"], "who": who}).json() == {"ok": True}
    assert sent == []
    assert c.post(f"{base}/push", json={"code": s["code"], "secret": "bad", "who": "yandev"}).status_code == 410
    r = c.post(f"{base}/push", json={"code": s["code"], "secret": s["secret"], "who": "@yandev"},
               headers={"user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0 Safari/537.36"})
    assert r.json() == {"ok": True} and len(sent) == 1
    uid, text, kw = sent[0]
    assert uid == OWNER and "Chrome · macOS" in text and s["match"] not in text      # the code is NOT in the message
    buttons = [b["callback_data"] for b in kw["reply_markup"]["inline_keyboard"][0]]
    assert len(buttons) == 4 and f"lm:{s['code']}:{s['match']}" in buttons
    _press(app, OWNER, f"lm:{s['code']}:{s['match']}")
    r = c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]})
    assert r.status_code == 200 and COOKIE in r.headers["set-cookie"]


def test_wrong_code_or_not_me_cancels(yan):
    app, c = yan
    _send_capture(app)
    app.db.touch_user({"id": OWNER, "first_name": "Ян", "username": "YanDev"}, status="approved")
    base = f"https://{ADMIN}/_yanos/auth"
    for data in ("wrong", "notme"):
        s = c.post(f"{base}/start").json()
        guess = "0000" if s["match"] != "0000" else "1111"
        _press(app, OWNER, f"lm:{s['code']}:{guess}" if data == "wrong" else f"lx:{s['code']}")
        assert c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]}).status_code == 410
        _press(app, OWNER, f"lm:{s['code']}:{s['match']}")                                # too late now
        assert c.post(f"{base}/poll", json={"code": s["code"], "secret": s["secret"]}).status_code == 410


def test_push_is_rate_limited_per_person(yan):
    app, c = yan
    sent = _send_capture(app)
    app.db.touch_user({"id": OWNER, "first_name": "Ян", "username": "YanDev"}, status="approved")
    base = f"https://{ADMIN}/_yanos/auth"
    for _ in range(5):
        s = c.post(f"{base}/start").json()
        c.post(f"{base}/push", json={"code": s["code"], "secret": s["secret"], "who": "yandev"})
    assert len(sent) == 3


def test_yanos_id_works_too(yan):
    app, c = yan
    sent = _send_capture(app)
    app.db.touch_user({"id": OWNER, "first_name": "Ян"}, status="approved")
    yid = app.db.ensure_yanos_id(OWNER)
    s = c.post(f"https://{ADMIN}/_yanos/auth/start").json()
    c.post(f"https://{ADMIN}/_yanos/auth/push", json={"code": s["code"], "secret": s["secret"], "who": yid.lower()})
    assert len(sent) == 1
