"""Survival classes and building: class numbers and abilities, falling and lifting in a team, barricades that stop
zombies and get broken, turrets that shoot and pay their owner, traps, repairs, limits and prices."""
import asyncio
import math
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie, spec


def _room(n=1):
    r = Survival(lambda *a: None, bp.MAPS["yard"])
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    for q in ps:                                                          # an open stretch of the yard to the south
        q.pos = [22.5, 0.0, 2.5]
    return r, ps


def _put(r, kind, x, z, wave=1):
    zb = Zombie(500 + r.next_z, kind, (x, r.map.ground(x, z), z), wave, len(r.players))
    r.next_z += 1
    r.zombies[zb.id] = zb
    return zb


def test_classes_and_abilities():
    async def go():
        r, (a, b) = _room(2)
        now = time.monotonic()
        assert a.cls == "assault" and spec(a, "p9")["dmg"] > D.W["p9"]["dmg"]
        r.on_buy(a, "cls:tank", now)
        assert a.cls == "tank" and a.max_hp == 150 and a.hp == 150 and a.armor >= 50
        r.on_message(a, {"t": "ability"})
        assert a.boost.get("fort") and a.ab_cd > now
        hp = a.hp + a.armor
        r.phase = "wave"
        r.hurt_player(a, None, 100)
        assert hp - (a.hp + a.armor) <= 100 * D.FORTIFY_TAKE + 1
        r.on_message(a, {"t": "ability"})                                 # on cool-down: nothing
        assert a.ab_cd - now <= D.CLASSES["tank"]["cd"] + 1
        r.phase = "prep"
        r.on_buy(b, "cls:medic", now)
        b.pos = [22.5, 0.0, 4.0]
        a.hp = 40
        r.phase = "wave"
        r.on_message(b, {"t": "ability"})
        assert a.hp == 40 + D.HEAL["hp"]
        r.phase = "wave"
        r.on_buy(b, "cls:assault", now)                                   # not during a wave
        assert b.cls == "medic"
    asyncio.run(go())


def test_taunt_draws_zombies_to_the_tank():
    async def go():
        r, (a, b) = _room(2)
        r.phase = "wave"
        a.pos, b.pos = [22.5, 0.0, 2.5], [22.5, 0.0, 9.5]
        a.cls = "tank"
        zb = _put(r, "walker", 22.5, 8.5)
        r.build_field()
        r.on_message(a, {"t": "ability"})
        z0 = zb.pos[2]
        for i in range(10):
            r.move_zombies(time.monotonic() + i * 0.07, 0.07)
        assert zb.pos[2] < z0                                             # walks away from b, toward the tank
    asyncio.run(go())


def test_falling_and_lifting():
    async def go():
        r, (a, b) = _room(2)
        r.phase = "wave"
        b.pos = [22.5, 0.0, 3.5]
        r.hurt_player(a, None, 500)
        assert a.alive and a.down and a.hp > 0
        r.hurt_player(a, None, 500)                                       # the fallen take no more damage
        assert a.down
        ma = b.money
        t = time.monotonic()
        for i in range(14):
            r.on_use(b, t + i * 0.25)
        assert not a.down and a.hp == int(a.max_hp * D.REVIVE_HP) and b.money == ma + D.TEAM_BONUS
        r.hurt_player(a, None, 500)
        assert a.down
        a.down_until = time.monotonic() - 1
        r.zombies = {zb.id: zb for zb in [_put(r, "walker", 30, 30)]}
        r.queue = ["walker"]
        r.tick(time.monotonic(), 0.07)
        assert not a.alive and not a.down
        r.hurt_player(b, None, 500)                                       # the last one standing simply dies
        assert not b.alive
        r.tick(time.monotonic(), 0.07)
        assert r.phase == "gameover"
    asyncio.run(go())


def test_solo_has_no_falling():
    async def go():
        r, (a,) = _room()
        r.phase = "wave"
        r.hurt_player(a, None, 500)
        assert not a.alive and not a.down
    asyncio.run(go())


def test_barricade_stops_and_breaks():
    async def go():
        r, (a,) = _room()
        a.money = 5000
        r.on_message(a, {"t": "build", "k": "barricade", "p": [22.5, 4.5], "yaw": 0})
        assert len(r.builds) == 1 and a.money == 5000 - D.BUILDS["barricade"]["price"]
        b = next(iter(r.builds.values()))
        r.on_message(a, {"t": "build", "k": "turret", "p": [22.5, 4.5], "yaw": 0})   # the cell is taken
        assert len(r.builds) == 1
        r.phase = "wave"
        zb = _put(r, "walker", 22.5, 5.2)
        assert r.walk(zb, 0, -0.5, 0.07) is b and zb.pos[2] == 5.2           # it cannot step into the barricade
        a.pos = [22.5, 0.0, 3.3]                                             # close behind it: the zombie goes straight
        r.build_field()
        hp = b["hp"]
        t = time.monotonic()
        for i in range(60):
            r.move_zombies(t + i * 0.07, 0.07)
        assert int(zb.pos[2]) != 4 and b["hp"] < hp
        b["hp"] = 1
        zb.last_hit = 0
        for i in range(30):
            r.move_zombies(t + 10 + i * 0.07, 0.07)
        assert b["id"] not in r.builds and any(f[0] == "bx" for f in r.fx)
    asyncio.run(go())


def test_turret_shoots_and_pays_and_repairs():
    async def go():
        r, (a,) = _room()
        a.money = 5000
        r.on_message(a, {"t": "build", "k": "turret", "p": [22.5, 3.5], "yaw": 0})
        tu = next(iter(r.builds.values()))
        r.phase = "wave"
        zb = _put(r, "walker", 22.5, 9.5)
        money = a.money
        t = time.monotonic()
        for i in range(200):
            r.turrets(t + i * 0.16)
            if zb.id not in r.zombies:
                break
        assert zb.id not in r.zombies and a.money > money and tu["ammo"] < D.BUILDS["turret"]["ammo"]
        tu["hp"] = 50
        ammo = tu["ammo"]
        for i in range(8):
            r.on_use(a, t + i * 0.25)
        assert tu["hp"] > 50 and tu["ammo"] > ammo
    asyncio.run(go())


def test_trap_hurts_and_limits_and_engineer_prices():
    async def go():
        r, (a,) = _room()
        a.money = 10000
        r.on_message(a, {"t": "build", "k": "trap", "p": [22.5, 5.5], "yaw": 0})
        trap = next(iter(r.builds.values()))
        r.phase = "wave"
        zb = _put(r, "walker", 22.5, 5.5)
        hp = zb.hp
        r.build_field()
        for i in range(10):
            zb.pos = [22.5, 0.0, 5.5]
            r.move_zombies(time.monotonic() + i * 0.07, 0.07)
        assert zb.hp < hp and trap["hp"] < D.BUILDS["trap"]["hp"]
        r.zombies = {}
        r.phase = "prep"
        for x in range(10):
            r.on_message(a, {"t": "build", "k": "turret", "p": [20.5 + x * 0.0, 1.5 + x], "yaw": 0})
        assert sum(1 for b in r.builds.values() if b["k"] == "turret") == D.BUILDS["turret"]["limit"]
        r.on_buy(a, "cls:engineer", time.monotonic())
        assert r.build_price(a, "turret") < D.BUILDS["turret"]["price"] and r.build_limit(a, "turret") == D.BUILDS["turret"]["limit"] + 1
    asyncio.run(go())
