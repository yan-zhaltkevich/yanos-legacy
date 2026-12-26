"""Blockpost: rounds, server-side hits through the map, buying, the bomb, movement checks and who may come in."""
import asyncio
import json
import math
import time

import pytest
from starlette.websockets import WebSocketDisconnect

from test_v8 import APP, A, login, yan  # noqa: F401  (fixture)
from yanos_core import blockpost as bp


WS = f"wss://{APP}/api/blockpost/ws"


def _aim(o, t):
    d = [t[i] - o[i] for i in range(3)]
    n = math.sqrt(sum(x * x for x in d))
    return [x / n for x in d]


def test_round_hits_buy_and_bomb():
    async def go():
        got = []
        r = bp.Room(lambda uid, k, won: got.append((uid, k, won)))
        a, b = r.join(None, 1, "aa"), r.join(None, 2, "bb")
        r.task.cancel()
        assert (a.team, b.team) == ("t", "ct")
        t0 = time.monotonic()                            # plant / defuse start from the real clock
        r.tick(t0, 0.07)
        assert r.phase == "starting"
        r.tick(t0 + 6, 0.07)
        assert r.phase == "freeze" and a.bomb and a.money == bp.START_MONEY
        r.on_buy(a, "rifle", t0 + 6)                      # too expensive
        assert 1 not in a.weapons
        r.on_buy(a, "armor", t0 + 6)
        assert a.armor == 100 and a.money == bp.START_MONEY - 650
        r.tick(t0 + 17, 0.07)
        assert r.phase == "live"
        # a wall between them: the shot stops
        a.pos, b.pos = [18.5, 0.0, 22.0], [24.5, 0.0, 22.0]
        r.on_fire(a, {"o": [18.5, a.eye, 22.0], "d": _aim([18.5, a.eye, 22.0], [24.5, 1.66, 22.0])}, t0 + 18)
        assert b.hp == 100
        # open line down the middle: a head shot with the pistol
        b.pos = [18.5, 0.0, 15.0]
        r.on_fire(a, {"o": [18.5, a.eye, 22.0], "d": _aim([18.5, a.eye, 22.0], [18.5, 1.66, 15.0])}, t0 + 19)
        assert not b.alive and a.kills == 1 and a.money == bp.START_MONEY - 650 + 300
        r.tick(t0 + 19.1, 0.07)
        assert r.phase == "over" and r.score == {"t": 1, "ct": 0}
        # next round: the bomb on the site
        r.tick(t0 + 25, 0.07)
        r.tick(t0 + 36, 0.07)
        assert r.phase == "live" and a.bomb
        a.pos = [5.5, 0.5, 5.5]
        r.on_message(a, {"t": "plant", "on": True})
        assert a.planting
        r.tick(t0 + 36 + bp.PLANT_TIME + 0.1, 0.07)
        assert r.phase == "planted" and r.bomb["st"] == "planted"
        # moving far in one step is refused and sent back
        before = list(b.pos)
        r.on_state(b, {"p": [b.pos[0], 0, b.pos[2] - 12], "a": [0, 0]}, t0 + 40)
        assert b.pos == before and not b.queue.empty()
    asyncio.run(go())


def test_socket_needs_a_session_and_a_nickname(yan):
    app, c = yan
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect(WS) as ws:
            ws.receive_text()
    app.db.touch_user({"id": A, "first_name": "U"}, status="approved")
    app.db.set_access("blockpost", [("all", 0)])
    h = login(app, A)
    with c.websocket_connect(WS, headers={"cookie": h["cookie"]}) as ws:
        with pytest.raises(WebSocketDisconnect) as e:
            ws.receive_text()
        assert e.value.code == 4402                      # no game nickname yet
    c.put("/api/games/me", headers=h, json={"nick": "Sandy"})
    with c.websocket_connect(WS, headers={"cookie": h["cookie"]}) as ws:
        hello = json.loads(ws.receive_text())
        assert hello["t"] == "hello" and len(hello["map"]) == bp.MAP_H
