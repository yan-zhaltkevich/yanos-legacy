"""Survival events: the support helicopter, supply crates, the horde, the generator to defend (and the blackout when
it falls), the hunt, and the final wave 30 that wins the run."""
import asyncio
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie


def _room(n=1):
    r = Survival(lambda *a: None, bp.MAPS["yard"])
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    for q in ps:
        q.pos = [22.5, 0.0, 2.5]
    return r, ps


def _wave(r, w, event=None, chance=None):
    r.wave = w - 1
    old = D.EVENT_CHANCE
    if chance is not None:
        D.EVENT_CHANCE = chance
    try:
        if event:
            saved = D.EVENTS
            D.EVENTS = (event,)
        r.start_wave(time.monotonic())
    finally:
        D.EVENT_CHANCE = old
        if event:
            D.EVENTS = saved


def test_helicopter_shoots_zombies():
    async def go():
        r, (a,) = _room()
        r.phase = "wave"
        now = time.monotonic()
        r.heli_next = now - 1
        zb = Zombie(5, "walker", (22.5, 0, 9.5), 1)
        r.zombies[zb.id] = zb
        r.helicopter(now, 0.07)
        assert r.heli and r.heli_next > now + 500
        money = a.money
        t = now
        for _ in range(200):
            t += 0.1
            r.helicopter(t, 0.1)
            if zb.id not in r.zombies:
                break
        assert zb.id not in r.zombies and a.money > money and any(f[0] == "t" for f in r.fx)
        r.helicopter(now + D.HELI["time"] + 1, 0.1)
        assert r.heli is None
    asyncio.run(go())


def test_supply_crate_falls_and_gives():
    async def go():
        r, (a,) = _room()
        r.phase = "prep"
        now = time.monotonic()
        r.supply_next = now - 1
        r.tick(now, 0.07)
        assert any(pr["k"] == "supply" for pr in r.projs) and r.supply_next > now + 100
        t = now
        for _ in range(200):
            t += 0.07
            r.projectiles(t, 0.07)
            if not r.projs:
                break
        crate = next(i for i, it in r.pickups.items() if it["kind"] == "supply")
        money, a.armor = a.money, 0
        a.pos = list(r.pickups[crate]["pos"])
        r.pick_up(t)
        assert a.money > money and a.armor == D.SUPPLY_LOOT["armor"] and a.id in r.pickups[crate]["takers"]
    asyncio.run(go())


def test_horde_and_hunt():
    async def go():
        r, (a,) = _room()
        _wave(r, 7, chance=0)
        plain = len(r.queue)
        _wave(r, 7, "horde", 1.0)
        assert r.event == "horde" and len(r.queue) > plain * 1.3
        _wave(r, 7, "hunt", 1.0)
        assert r.event == "hunt" and ("hunt", True) in r.queue
        r.queue = [("hunt", True)]
        r.phase, r.spawn_at = "wave", 0
        r.tick(time.monotonic(), 0.07)
        zb = r.zombies[r.hunt_id]
        assert zb.elite and zb.kind == D.HUNT["kind"]
        money = a.money
        r.hit_zombie(a, zb, 10 ** 7, False)
        assert a.money >= money + D.HUNT["bonus"][0] and r.hunt_id == 0
    asyncio.run(go())


def test_generator_defence_and_blackout():
    async def go():
        r, (a,) = _room()
        _wave(r, 7, "generator", 1.0)
        assert r.event == "generator" and r.gen and r.gen["id"] in r.builds
        money = a.money
        r.queue, r.zombies = [], {}
        r.tick(time.monotonic(), 0.07)                                    # the wave ends with the generator standing
        assert r.gen is None and a.money >= money + D.GENERATOR["bonus"][0] + D.WAVE_BONUS(7)
        _wave(r, 8, "generator", 1.0)
        r.break_build(r.gen)
        assert r.event == "blackout" and r.gen is None
    asyncio.run(go())


def test_zombies_go_for_the_generator():
    async def go():
        r, (a,) = _room()
        _wave(r, 7, "generator", 1.0)
        r.queue = []
        g = r.gen
        zx, zz = r.open_cells((g["pos"][0], g["pos"][2]), 1.5, 2.5)[0]
        zb = Zombie(10, "walker", (zx, g["pos"][1], zz), 7)
        r.zombies = {zb.id: zb}
        fx, fz = max(r.open_cells((g["pos"][0], g["pos"][2]), 9, 16), key=lambda c: (c[0] - zx) ** 2 + (c[1] - zz) ** 2)   # the player is far away
        a.pos = [fx, r.map.ground(fx, fz), fz]
        r.build_field()
        hp = g["hp"]
        t = time.monotonic()
        for i in range(120):
            r.move_zombies(t + i * 0.07, 0.07)
        assert g["hp"] < hp
    asyncio.run(go())


def test_final_wave_wins_the_run():
    async def go():
        msgs = []
        r, (a,) = _room()
        r.all = lambda m: msgs.append(m)
        _wave(r, D.FINAL_WAVE)
        kinds = [k for k, _ in r.queue]
        assert r.event == "final" and all(b in kinds for b in D.BOSSES)
        r.queue, r.zombies = [], {}
        r.phase = "wave"
        r.tick(time.monotonic(), 0.07)
        assert r.phase == "gameover" and any(m.get("t") == "victory" for m in msgs)
    asyncio.run(go())
