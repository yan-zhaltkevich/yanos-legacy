"""Realms: the rules (move, attack, recruit, capture) are checked on the server, and the computer plays a game to the end."""
from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import realms


def test_rules_and_a_whole_game_against_the_computer():
    s = realms.new_state([{"tg": 1, "nick": "a"}, {"tg": 0, "nick": "AI", "ai": True}], 42)
    g = realms.Game(s)
    u = next(x for x in s["units"] if x["owner"] == 0)
    cells = g.reach(u)
    far = max(cells, key=lambda c: abs(c[0] - u["x"]) + abs(c[1] - u["y"]))
    assert g.act(0, {"t": "move", "u": u["id"], "x": 11, "y": 11}) == "too_far"
    assert g.act(0, {"t": "move", "u": u["id"], "x": far[0], "y": far[1]}) is None
    assert g.act(0, {"t": "move", "u": u["id"], "x": u["x"], "y": u["y"]}) == "bad_unit"          # moved already
    assert g.act(1, {"t": "end"}) == "not_your_turn"
    assert g.act(0, {"t": "recruit", "kind": "catapult"}) is None or s["players"][0]["gold"] < 10   # 10 gold: a catapult fits exactly
    assert g.act(0, {"t": "recruit", "kind": "warrior"}) == "cannot_recruit"                      # the castle is taken now
    # a fight: two units side by side
    a = next(x for x in s["units"] if x["owner"] == 0 and x["attacked"] is False)
    foe = next(x for x in s["units"] if x["owner"] == 1)
    foe["x"], foe["y"] = a["x"] + 1, a["y"]
    hp = foe["hp"]
    assert g.act(0, {"t": "attack", "u": a["id"], "target": foe["id"]}) is None and foe["hp"] < hp
    # the computer and a passive human: the game ends within the round limit
    for _ in range(400):
        if s["status"] != "play":
            break
        if s["turn"] == 0:
            g.act(0, {"t": "end"})
        else:
            g.ai_turn()
    assert s["status"] == "over" and s["winner"] in (0, 1)


def test_online_lobby_and_turns(yan):
    app, c = yan
    app.db.set_access("realms", [("all", 0)])
    ha, hb = login(app, A), login(app, B)
    c.put("/api/games/me", headers=ha, json={"nick": "King"})
    c.put("/api/games/me", headers=hb, json={"nick": "Queen"})
    r = c.post("/api/realms", headers=ha, json={"people": 2, "bots": 0}).json()
    assert r["code"]
    gid = c.post("/api/realms/join", headers=hb, json={"code": r["code"]}).json()["id"]
    st = c.get(f"/api/realms/{gid}", headers=ha).json()
    assert st["status"] == "play" and st["turn"] == 0 and st["me"] == 0
    assert c.post(f"/api/realms/{gid}/act", headers=hb, json={"acts": [{"t": "end"}]}).status_code == 409
    st = c.post(f"/api/realms/{gid}/act", headers=ha, json={"acts": [{"t": "end"}]}).json()
    assert st["turn"] == 1
    bell = c.get("/api/notices", headers=hb).json()
    assert any(i["kind"] == "realms_turn" for i in bell["items"])
    assert c.get(f"/api/realms/{gid}", headers=login(app, 1009)).status_code == 404
