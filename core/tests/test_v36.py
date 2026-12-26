"""Survival weapon skins: opened by the level, bosses, a thousand kills and the final wave; kept between runs; only
an opened skin can be worn; others see it."""
import asyncio
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Profiles, Survival, Zombie
from yanos_core.db import DB


def _room(db, n=1):
    r = Survival(lambda *a: None, bp.MAPS["yard"], None, Profiles(db))
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    return r, ps


def test_skins_open_and_are_kept():
    async def go():
        db = DB(":memory:")
        sent = []
        r, (a,) = _room(db)
        r.send = lambda q, m: sent.append(m)
        assert a.wskins == set() and a.wskin == ""
        r.on_buy(a, "wskin:gold", time.monotonic())
        assert a.wskin == ""                                                  # not opened yet
        r.phase, r.wave = "wave", 15
        boss = Zombie(9, "colossus", (a.pos[0], 0, a.pos[2] + 4), 15)
        r.zombies[boss.id] = boss
        r.hit_zombie(a, boss, 10 ** 8, False)
        assert "gold" in a.wskins and any(m.get("t") == "wskin" and m["k"] == "gold" for m in sent)
        r.on_buy(a, "wskin:gold", time.monotonic())
        assert a.wskin == "gold"
        r.gain(a, 10 ** 5)
        assert "carbon" in a.wskins
        a.kills_total = 999
        zb = Zombie(10, "walker", (a.pos[0], 0, a.pos[2] + 3), 1)
        r.zombies[zb.id] = zb
        r.hit_zombie(a, zb, 10 ** 5, False)
        assert "glitch" in a.wskins
        r.save(a)
        r2, (b,) = _room(db)
        assert b.wskin == "gold" and {"gold", "carbon", "glitch"} <= b.wskins
        snap = []
        r2.send = lambda q, m: snap.append(m)
        r2.snapshot(time.monotonic())
        s = next(m for m in snap if m.get("t") == "s")
        assert s["ps"][0][12] == "gold" and s["me"]["wsk"] == "gold"
        r2.on_buy(b, "wskin:", time.monotonic())
        assert b.wskin == ""
        assert set(D.WSKINS) == {"carbon", "blood", "toxic", "glitch", "gold", "void"}
    asyncio.run(go())


def test_victory_opens_void():
    async def go():
        r, (a,) = _room(DB(":memory:"))
        r.wave = D.FINAL_WAVE
        r.victory(time.monotonic())
        assert "void" in a.wskins
    asyncio.run(go())
