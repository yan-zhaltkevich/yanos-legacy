"""Ammunition in the buy menu, the bell's mail counter that follows the mail settings, videos played in chats."""
import asyncio
import json
import time

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import blockpost as bp


def test_buy_ammunition():
    async def go():
        r = bp.Room(lambda *a: None)
        a = r.join(None, 1, "aa")
        r.task.cancel()
        a.money = 1000
        a.ammo["pistol"][1] = 0
        r.on_buy(a, "ammo", time.monotonic())                   # warm-up: buying is open in the spawn
        assert a.ammo["pistol"][1] == bp.WEAPONS["pistol"]["res"] and a.money == 900
        r.on_buy(a, "ammo", time.monotonic())                   # full already: nothing is taken
        assert a.money == 900
    asyncio.run(go())


def test_bell_mail_counts_only_boxes_with_notifications(yan):
    app, c = yan
    app.db.set_access("mail", [("all", 0)])
    h = login(app, A)
    app.db.put_mail_account("m1", A, {"email": "a@x.pl", "imap_host": "imap.x.pl", "unread": 120, "notify": False}, b"x")
    app.db.put_mail_account("m2", A, {"email": "b@x.pl", "imap_host": "imap.x.pl", "unread": 7, "notify": True}, b"x")
    assert c.get("/api/notices", headers=h).json()["mail"] == 7
    c.post("/api/notices/read", headers=h, json={"all": True})
    assert c.get("/api/notices", headers=h).json()["mail"] == 0          # "mark all as read" sets the baseline
    acc = app.db.mail_accounts(A)
    m2 = next(x for x in acc if x["email"] == "b@x.pl")
    app.db.put_mail_account("m2", A, {**{k: m2[k] for k in ("email", "imap_host", "notify")}, "unread": 9}, b"x")
    assert c.get("/api/notices", headers=h).json()["mail"] == 2          # only what came after


def test_chat_video_plays_in_the_chat(yan):
    app, c = yan
    for u in (A, B):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])

    async def send_get(chat_id, text, **kw):
        return 1
    app.bot.send_get = send_get
    ha = login(app, A)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    app.db._q("INSERT INTO chat_messages(chat, channel, tg_id, text, attach, ts) VALUES (?, '', ?,?,?,?)",
              (cid, A, "", json.dumps({"t": "file", "name": "clip.mp4", "size": 5, "mime": "video/mp4", "fid": "f1"}), int(time.time())))
    mid = app.db._q("SELECT MAX(id) FROM chat_messages")[0][0]
    p = app.launcher.chat.cache._path(f"chat{mid}")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"12345")
    r = c.get(f"/api/chat/{cid}/file/{mid}", headers=ha)
    assert r.status_code == 200 and r.headers["content-type"].startswith("video/mp4") and r.headers["content-disposition"].startswith("inline")


def test_site_integrations_and_ads():
    from yanos_core import sites
    d = sites.clean_draft(sites.default_draft("Ann Lee", "en", False, "bot"), False)
    page = sites.render_home(d, "en", "https://ann-lee.example", [], "bot", nonce="n1")
    assert "<script src" not in page and "googletagmanager" not in page and "'nonce-" not in sites.site_csp(d, "n1")
    raw = {**d, "integrations": {"google_verify": "abcdefghijklmnop", "ga4": "G-ABC123", "adsense": "ca-pub-1234567890123456",
                                 "bing_verify": "<script>", "noindex": False},
           "blocks": d["blocks"] + [{"id": "ad1", "type": "ad", "data": {"en": {"slot": "98765"}}}]}
    d2 = sites.clean_draft(raw, False)
    assert d2["integrations"]["bing_verify"] == "" and d2["integrations"]["ga4"] == "G-ABC123"
    page = sites.render_home(d2, "en", "https://ann-lee.example", [], "bot", nonce="n2")
    assert 'name="google-site-verification" content="abcdefghijklmnop"' in page
    assert 'nonce="n2"' in page and "gtag/js?id=G-ABC123" in page and 'data-ad-slot="98765"' in page and 'id="cc"' in page
    assert "'nonce-n2'" in sites.site_csp(d2, "n2")
    assert sites.ads_txt(d2).startswith("google.com, pub-1234567890123456, DIRECT")


def test_achievements_rating_and_voxel_avatar(yan):
    app, c = yan
    app.db.set_access("spider", [("all", 0)])
    app.db.set_access("match3", [("all", 0)])
    h = login(app, A)
    assert c.put("/api/games/me", headers=h, json={"nick": "Vox", "avatar": "v:1-2-3-4-5-6"}).json()["player"]["avatar"] == "v:1-2-3-4-5-6"
    assert c.put("/api/games/me", headers=h, json={"nick": "Vox", "avatar": "v:9-9"}).json()["player"]["avatar"] != "v:9-9"
    r = c.post("/api/games/spider/score", headers=h, json={"board": "s4", "score": 900, "level": 1}).json()
    assert set(r["achievements"]) == {"spider_win", "spider_4"}
    assert c.post("/api/games/spider/score", headers=h, json={"board": "s4", "score": 950, "level": 1}).json()["achievements"] == []
    c.post("/api/games/match3/score", headers=h, json={"board": "stars", "score": 30, "level": 12})
    ach = c.get("/api/games/achievements", headers=h).json()
    assert ach["points"] == 10 + 50 + 10
    top = c.get("/api/games/rating", headers=h).json()
    assert top["top"][0]["nick"] == "Vox" and top["top"][0]["score"] == 70 and top["my_rank"] == 1
