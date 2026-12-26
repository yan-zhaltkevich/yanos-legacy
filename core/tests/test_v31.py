"""Survival arsenal and bosses: rarity upgrades, the minigun's spin-up, grenade launcher and plasma, flames that burn,
lightning that jumps, the cleaver's life leech; bosses with weak zones, phases, attacks and rewards for everyone."""
import asyncio
import math
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie, rarity, spec


def _room(n=1):
    r = Survival(lambda *a: None, bp.MAPS["yard"])
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    for q in ps:                                                          # an open stretch of the yard to the south
        q.pos = [22.5, 0.0, 2.5]
    return r, ps


def _put(r, kind, p, dx=3.0, dz=0.0, wave=1):
    zb = Zombie(700 + len(r.zombies) + r.next_z, kind, (p.pos[0] + dx, p.pos[1], p.pos[2] + dz), wave, len(r.players))
    r.next_z += 1
    r.zombies[zb.id] = zb
    return zb


def _aim(p, zb, y=1.0):
    o = [p.pos[0], p.eye, p.pos[2]]
    v = [zb.pos[0] - o[0], zb.pos[1] + y * zb.size - o[1], zb.pos[2] - o[2]]
    n = math.sqrt(sum(x * x for x in v))
    return {"o": o, "d": [x / n for x in v]}


def _give(r, p, name):
    p.money = 50000
    if r.phase == "prep":
        r.on_buy(p, name, time.monotonic())
    else:
        r.give(p, name)
    p.slot = next(s for s, n in p.weapons.items() if n == name)


def test_rarity_upgrades_in_the_shop():
    async def go():
        r, (p,) = _room()
        _give(r, p, "ak")
        assert rarity(p, "ak") == "common"
        base = spec(p, "ak")["dmg"]
        money = p.money
        cost = r.upgrade_cost(p, "ak")
        r.on_buy(p, "up:ak", time.monotonic())
        assert rarity(p, "ak") == "uncommon" and p.money == money - cost and spec(p, "ak")["dmg"] > base
        for _ in range(5):
            r.on_buy(p, "up:ak", time.monotonic())
        assert rarity(p, "ak") == "legendary" and r.upgrade_cost(p, "ak") == 0
        _give(r, p, "guitar")
        assert rarity(p, "guitar") == "legendary"
        r.on_buy(p, "cleaver", time.monotonic())                          # a boss's weapon is not sold
        assert "cleaver" not in p.ammo
    asyncio.run(go())


def test_minigun_spins_up():
    async def go():
        r, (p,) = _room()
        _give(r, p, "minigun")
        t0 = time.monotonic() + 1
        shots = 0
        t = t0
        while t < t0 + 0.3:
            before = p.ammo["minigun"][0]
            r.on_fire(p, {"o": [p.pos[0], p.eye, p.pos[2]], "d": [0, 0, -1]}, t)
            shots += before - p.ammo["minigun"][0]
            t += 0.01
        early = shots
        shots = 0
        t1 = t
        while t < t1 + 0.3:
            before = p.ammo["minigun"][0]
            r.on_fire(p, {"o": [p.pos[0], p.eye, p.pos[2]], "d": [0, 0, -1]}, t)
            shots += before - p.ammo["minigun"][0]
            t += 0.01
        t2 = t + 1.0
        late = 0
        t = t2
        while t < t2 + 0.3:
            before = p.ammo["minigun"][0]
            r.on_fire(p, {"o": [p.pos[0], p.eye, p.pos[2]], "d": [0, 0, -1]}, t)
            late += before - p.ammo["minigun"][0]
            t += 0.01
        assert late == early and shots > early                           # a pause spins it down again
    asyncio.run(go())


def test_grenade_launcher_and_plasma_burst():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        for name in ("gl", "plasma"):
            _give(r, p, name)
            zb = _put(r, "brute", p, dx=0, dz=6)
            hp = zb.hp
            r.on_fire(p, _aim(p, zb), time.monotonic() + 5)
            assert r.projs and r.projs[-1]["k"] == D.W[name]["proj"]
            t = time.monotonic()
            for _ in range(60):
                t += 0.03
                r.projectiles(t, 0.03)
                if not r.projs:
                    break
            assert not r.projs and zb.hp < hp
            assert any(f[0] == "x" and f[5] == D.W[name]["proj"] for f in r.fx)
            r.zombies = {}
            p.last_fire = 0
    asyncio.run(go())


def test_flames_burn_and_lightning_jumps():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        _give(r, p, "flamer")
        zb = _put(r, "walker", p, dx=0, dz=3)
        r.on_fire(p, _aim(p, zb), time.monotonic() + 5)
        assert zb.burn_until > time.monotonic()
        hp = zb.hp
        r.zombies = {zb.id: zb}
        now = time.monotonic()
        r.build_field()
        for i in range(20):
            zb.pos = [p.pos[0], p.pos[1], p.pos[2] + 3]
            r.move_zombies(now + i * 0.07, 0.07)
        assert zb.id not in r.zombies or zb.hp < hp
        r.zombies = {}
        _give(r, p, "tesla")
        group = [_put(r, "walker", p, dx=dx, dz=6) for dx in (0, 1.6, 3.2, 4.8)]
        r.on_fire(p, _aim(p, group[0]), time.monotonic() + 9)
        assert sum(1 for z in group if z.id not in r.zombies or z.hp < z.max) >= 3
        assert any(f[0] == "e" and len(f) >= 1 + 3 * 3 for f in r.fx)
    asyncio.run(go())


def test_cleaver_heals():
    async def go():
        r, (p,) = _room()
        r.give(p, "cleaver")
        p.hp = 50
        zb = _put(r, "brute", p, dx=0, dz=1.5)
        p.yaw = math.pi
        r.on_fire(p, _aim(p, zb), time.monotonic() + 5)
        assert p.hp == 50 + D.W["cleaver"]["leech"]
    asyncio.run(go())


def test_boss_weak_zone_phases_and_rewards():
    async def go():
        r, (a, b) = _room(2)
        r.phase, r.wave = "wave", 5
        msgs = []
        r.all = lambda m: msgs.append(m)
        boss = _put(r, "butcher", a, dx=0, dz=6, wave=5)
        assert boss.boss and boss.max > D.Z["butcher"]["hp"]                  # stronger for two players
        boss.yaw = math.atan2(a.pos[0] - boss.pos[0], -(a.pos[2] - boss.pos[2]))
        hp = boss.hp
        r.hit_zombie(a, boss, 100, False, part="body")
        body = hp - boss.hp
        hp = boss.hp
        r.hit_zombie(a, boss, 100, False, part="weak")
        assert hp - boss.hp > body * 1.4
        assert boss.boxes()[0][0] == "weak"
        r.hit_zombie(a, boss, boss.hp - int(boss.max * 0.5), False)
        assert boss.phase == 1 and any(m.get("t") == "boss_phase" for m in msgs)
        ma, mb = a.money, b.money
        r.hit_zombie(a, boss, 10 ** 6, False)
        assert boss.id not in r.zombies
        assert b.money >= mb + D.BOSS_BONUS(5) and any(m.get("t") == "boss_down" for m in msgs)
        gifts = [i for i, it in r.pickups.items() if "takers" in it]
        assert {r.pickups[i]["kind"] for i in gifts} == set(D.BOSS_REWARD["butcher"])
        for q in (a, b):
            for i in gifts:
                q.pos = list(r.pickups[i]["pos"])
                r.pick_up(time.monotonic())
        assert "cleaver" in a.ammo and "cleaver" in b.ammo
        assert rarity(a, "cleaver") in ("epic", "legendary")
    asyncio.run(go())


def test_boss_attacks():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        now = time.monotonic()
        bu = _put(r, "butcher", p, dx=0, dz=9, wave=5)
        r.build_field()
        if r.los((bu.pos[0], bu.pos[1] + 2.8, bu.pos[2]), (p.pos[0], p.pos[1] + 1.2, p.pos[2])):
            r.move_zombies(now, 0.07)
            assert any(pr["k"] == "cleaver" for pr in r.projs)
        r.zombies, r.projs = {}, []
        co = _put(r, "colossus", p, dx=0, dz=2.5, wave=15)
        hp = p.hp + p.armor
        r.move_zombies(now, 0.07)
        assert p.hp + p.armor < hp and any(f[0] == "slam" for f in r.fx)
        co.hp = int(co.max * 0.2)
        r.check_phase(co)
        assert co.phase == 2 and co.front == 0
        r.zombies = {}
        qn = _put(r, "queen", p, dx=0, dz=10, wave=10)
        qn.phase = 1
        n = len(r.zombies)
        r.move_zombies(now, 0.07)
        assert len(r.zombies) > n                                             # she calls help
    asyncio.run(go())
