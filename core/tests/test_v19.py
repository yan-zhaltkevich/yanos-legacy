"""Games: one unique nickname, impossible scores refused, leaderboards show nicknames only."""
import json

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)


def test_nicknames_and_leaderboards(yan):
    app, c = yan
    for g in ("spider", "match3", "gamecenter"):
        app.db.set_access(g, [("all", 0)])
    ha, hb = login(app, A), login(app, B)
    assert c.post("/api/games/spider/score", headers=ha, json={"board": "s1", "score": 700}).status_code == 409   # a nickname first
    assert c.put("/api/games/me", headers=ha, json={"nick": "ab"}).status_code == 400
    assert c.put("/api/games/me", headers=ha, json={"nick": "Ace Player", "avatar": "🦊"}).status_code == 200
    assert c.put("/api/games/me", headers=hb, json={"nick": "ace player"}).status_code == 409                    # unique, any case
    c.put("/api/games/me", headers=hb, json={"nick": "Bee"})
    assert c.post("/api/games/spider/score", headers=ha, json={"board": "s1", "score": 99999}).status_code == 400  # impossible
    assert c.post("/api/games/spider/score", headers=ha, json={"board": "s1", "score": 700}).json()["record"] is True
    r = c.post("/api/games/spider/score", headers=hb, json={"board": "s1", "score": 900}).json()
    assert r["rank"] == 1
    assert c.post("/api/games/spider/score", headers=ha, json={"board": "s1", "score": 600}).json() | {"achievements": []} == {"ok": True, "record": False, "rank": 2, "achievements": []}
    top = c.get("/api/games/spider/top?board=s1", headers=ha).json()["top"]
    assert [t["nick"] for t in top] == ["Bee", "Ace Player"] and top[1]["me"] is True
    text = json.dumps(top)
    assert str(A) not in text and "U1001" not in text and str(app.db.get_user(A)["yanos_id"]) not in text   # never real names or ids
    center = c.get("/api/games/center", headers=ha).json()
    spider = next(g for g in center["games"] if g["id"] == "spider")
    assert spider["players"] == 2 and spider["mine"][0]["best"] == 700
    app.db.set_access("match3", [])
    assert c.post("/api/games/match3/score", headers=hb, json={"board": "stars", "score": 3}).status_code == 404  # no access, no results


def test_chat_list_and_ai_stay_inside_the_chat(yan):
    app, c = yan
    for u in (A, B, 1003):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])

    async def send_get(chat_id, text, **kw):
        return 1
    app.bot.send_get = send_get
    ha, hb, hc = login(app, A), login(app, B), login(app, 1003)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    items = c.post(f"/api/chat/{cid}/list", headers=ha, json={"text": "milk\nbread\n\n"}).json()["items"]
    assert [i["text"] for i in items] == ["milk", "bread"]
    c.put(f"/api/chat/{cid}/list/{items[0]['id']}", headers=hb, json={"done": True})
    assert c.get(f"/api/chat/{cid}/list", headers=ha).json()["items"][-1]["done"] is True
    assert c.get(f"/api/chat/{cid}/list", headers=hc).status_code == 404
    assert c.post(f"/api/chat/{cid}/list", headers=hc, json={"text": "x"}).status_code == 404
    c.post(f"/api/chat/{cid}/messages", headers=hb, json={"text": "see you at 7?"})
    seen = []

    async def fake_ai(uid, system, msgs, js=False):
        seen.append((uid, msgs[0]["text"]))
        return '{"replies": ["Yes!", "Sure", "At 8?"]}' if js else "ok"
    app.launcher.chat.ai = fake_ai
    assert c.post(f"/api/chat/{cid}/ai", headers=ha, json={"action": "replies"}).json()["replies"] == ["Yes!", "Sure", "At 8?"]
    assert seen[-1][0] == A and "see you at 7?" in seen[-1][1]
    assert c.post(f"/api/chat/{cid}/ai", headers=hc, json={"action": "summary"}).status_code == 404
