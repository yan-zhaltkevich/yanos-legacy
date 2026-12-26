"""Chats: reactions, read marks, revisions, presence / status / photo privacy. Calendar invitations."""
import json

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)

C = 1003
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 100


def _setup(app):
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    for a in ("chat", "calendar"):
        app.db.set_access(a, [("all", 0)])

    async def send_get(chat_id, text, **kw):
        return 1
    app.bot.send_get = send_get


def test_reactions_reads_and_revisions(yan):
    app, c = yan
    _setup(app)
    ha, hb = login(app, A), login(app, B)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    mid = c.post(f"/api/chat/{cid}/messages", headers=ha, json={"text": "hi"}).json()["id"]
    r = c.get(f"/api/chat/{cid}/messages", headers=ha).json()
    assert r["read"] < mid and r["peer"]["online"] is False                     # B has not read it, B never came (nor wrote)
    c.get(f"/api/chat/{cid}/messages", headers=hb)                               # B opens the chat
    c.post(f"/api/chat/{cid}/messages", headers=hb, json={"text": "hey"})
    r = c.get(f"/api/chat/{cid}/messages", headers=ha).json()
    assert r["read"] >= mid and r["peer"]["online"] is True
    rev = r["rev"]
    assert c.post(f"/api/chat/{cid}/messages/{mid}/react", headers=hb, json={"emoji": "💩"}).status_code == 400   # only the offered set
    assert c.post(f"/api/chat/{cid}/messages/{mid}/react", headers=hb, json={"emoji": "👍"}).json()["re"] == [{"e": "👍", "n": 1, "mine": True}]
    st = c.get(f"/api/chat/{cid}/state?from={mid}", headers=ha).json()
    assert st["rev"] > rev and st["re"][str(mid)] == [{"e": "👍", "n": 1, "mine": False}]
    c.post(f"/api/chat/{cid}/messages/{mid}/react", headers=hb, json={"emoji": "👍"})          # the same again takes it back
    assert c.get(f"/api/chat/{cid}/state?from={mid}", headers=ha).json()["re"] == {}
    c.delete(f"/api/chat/{cid}/messages/{mid}", headers=ha)
    assert mid not in c.get(f"/api/chat/{cid}/state?from={mid}", headers=hb).json()["ids"]
    hc = login(app, C)                                                            # outsiders see nothing
    assert c.get(f"/api/chat/{cid}/state", headers=hc).status_code == 404
    assert c.post(f"/api/chat/{cid}/messages/{mid}/react", headers=hc, json={"emoji": "👍"}).status_code == 404


def test_status_and_photo_only_for_people_you_share_a_chat_with(yan):
    app, c = yan
    _setup(app)
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    c.post(f"/api/chat/{cid}/messages", headers=ha, json={"text": "hi"})                          # A answered: B may see A now
    c.put("/api/chat-me", headers=ha, json={"status": "At work", "emoji": "💼", "hours": 2, "show_online": False, "name": "Ann"})
    c.post("/api/chat-me/photo", headers={**ha, "content-type": "image/jpeg"}, content=JPEG)
    assert c.post("/api/chat-me/photo", headers={**ha, "content-type": "image/jpeg"}, content=b"<svg>").status_code == 400
    info = c.get(f"/api/chat/{cid}", headers=hb).json()
    ann = next(m for m in info["members"] if m["tg_id"] == A)
    assert ann["name"] == "Ann" and ann["pres"]["status"] == "At work" and ann["pres"]["online"] is False and ann["pres"]["seen"] is None
    assert c.get(f"/api/avatar/{A}", headers=hb).content == JPEG
    assert c.get(f"/api/avatar/{A}", headers=hc).status_code == 404                # C shares no chat with A
    c.put("/api/chat-me", headers=ha, json={"avatar": "none"})
    assert c.get(f"/api/avatar/{A}", headers=hb).status_code == 404


def test_calendar_invitations(yan):
    app, c = yan
    _setup(app)
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]})
    told = []

    async def notify_user(uid, text, **kw):
        told.append((uid, text))
    app.bot.notify_user = notify_user
    app.db.put_doc("calendar", A, "events", "e1", json.dumps({"title": "Dinner", "date": "2026-10-20", "time": "19:00", "notes": "bring wine"}))
    r = c.post("/api/calendar/invite/e1", headers=ha, json={"guests": [B, C]}).json()      # C shares no chat with A: skipped
    assert [g["tg_id"] for g in r["guests"]] == [B] and told[-1][0] == B and "Dinner" in told[-1][1]
    assert c.post("/api/calendar/invite/nope", headers=ha, json={"guests": [B]}).status_code == 404
    inv = c.get("/api/calendar/invites", headers=hb).json()["invites"][0]
    assert inv["event"]["title"] == "Dinner" and inv["status"] == "pending"
    assert c.post(f"/api/calendar/invites/{inv['id']}", headers=hc, json={"status": "yes"}).status_code == 404
    c.post(f"/api/calendar/invites/{inv['id']}", headers=hb, json={"status": "yes"})
    copy = json.loads(app.db.doc("calendar", B, "events", f"inv-{inv['id']}")["data"])
    assert copy["title"] == "Dinner" and copy["invite"] == inv["id"] and told[-1][0] == A
    # the author moves the event: the guest's copy follows and the guest is told
    app.db.put_doc("calendar", A, "events", "e1", json.dumps({"title": "Dinner", "date": "2026-10-21", "time": "20:00", "guests": [B]}))
    c.post("/api/calendar/invite/e1", headers=ha, json={"guests": [B]})
    assert json.loads(app.db.doc("calendar", B, "events", f"inv-{inv['id']}")["data"])["date"] == "2026-10-21" and told[-1][0] == B
    # a guest's copy can not be used to invite others
    assert c.post(f"/api/calendar/invite/inv-{inv['id']}", headers=hb, json={"guests": [A]}).status_code == 404
    c.delete("/api/calendar/invite/e1", headers=ha)
    assert app.db.doc("calendar", B, "events", f"inv-{inv['id']}") is None and "Dinner" in told[-1][1]


def test_status_emoji_is_only_an_emoji():
    from yanos_core.chat import _emoji
    assert _emoji("💼") == "💼" and _emoji("👍🏽") == "👍🏽"
    assert _emoji("abc") == "" and _emoji("12") == "" and _emoji("<b>") == "" and _emoji("Ж") == "" and _emoji("") == ""
