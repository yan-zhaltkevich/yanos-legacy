"""Shadow Duel online: two players meet, the guest's buttons reach the host and the host's fight reaches the guest."""
import json

from test_v8 import APP, A, B, login, yan  # noqa: F401  (fixture)

WS = f"wss://{APP}/api/duel/ws"


def test_quick_match_and_private_room(yan):
    app, c = yan
    app.db.set_access("shadow", [("all", 0)])
    ha, hb = login(app, A), login(app, B)
    c.put("/api/games/me", headers=ha, json={"nick": "Alpha"})
    c.put("/api/games/me", headers=hb, json={"nick": "Bravo"})
    with c.websocket_connect(WS + "?mode=1v1", headers={"cookie": ha["cookie"]}) as wa:
        hello = json.loads(wa.receive_text())
        assert hello["t"] == "hello" and hello["host"] and hello["slot"] == 0
        with c.websocket_connect(WS + "?mode=1v1", headers={"cookie": hb["cookie"]}) as wb:
            assert json.loads(wb.receive_text())["slot"] == 1
            kinds = set()
            for _ in range(3):
                kinds.add(json.loads(wa.receive_text())["t"])
            assert "start" in kinds
            wb.send_text(json.dumps({"t": "in", "k": {"l": True}}))
            while True:
                m = json.loads(wa.receive_text())
                if m["t"] == "in":
                    assert m["s"] == 1 and m["k"] == {"l": True}
                    break
            wa.send_text(json.dumps({"t": "state", "f": [[1, 0]], "sc": [0, 0]}))
            while True:
                m = json.loads(wb.receive_text())
                if m["t"] == "state":
                    break
            wa.send_text(json.dumps({"t": "end", "winners": [0]}))
            while json.loads(wb.receive_text())["t"] != "end":
                pass
    assert c.get("/api/games/shadow/top?board=wins", headers=ha).json()["top"][0]["nick"] == "Alpha"
    # a wrong code is refused
    with c.websocket_connect(WS + "?mode=1v1&code=ZZZZ", headers={"cookie": ha["cookie"]}) as w:
        assert json.loads(w.receive_text())["t"] == "nocode"
