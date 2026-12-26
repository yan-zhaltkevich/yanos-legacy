"""Survival maps: five new places that can be played, barrels that blow up (in a chain), doors zombies must break,
stashes, toxic sludge and live rails, and the map lists of the lobby."""
import asyncio
import math
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie


def _room(key, n=1):
    r = Survival(lambda *a: None, bp.MAPS[key])
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    return r, ps


def test_maps_and_lists():
    for key in ("city", "factory", "metro", "base", "lab"):
        m = bp.MAPS[key]
        assert key in bp.PVE_MAPS and key not in bp.PVP_MAPS
        assert m.props and m.atmo and m.pal
        kinds = {p["k"] for p in m.props}
        assert {"door", "stash", "lamp"} <= kinds
    assert bp.cell_h("v") == 3


def test_doors_and_stashes_at_the_start():
    async def go():
        r, (a,) = _room("lab")
        doors = [b for b in r.builds.values() if b["k"] == "door"]
        stashes = [i for i, it in r.pickups.items() if it["kind"] == "stash"]
        assert len(doors) == sum(1 for p in bp.MAPS["lab"].props if p["k"] == "door") and stashes
        assert all(b["by"] == 0 for b in doors) and a.ammo
        money, a.nades = a.money, 0
        a.pos = list(r.pickups[stashes[0]]["pos"])
        r.pick_up(time.monotonic())
        assert a.money > money and a.nades == D.STASH["nades"]
        assert a.id in r.pickups[stashes[0]]["takers"]
        assert a.ammo and r.build_limit(a, "door") == 0
    asyncio.run(go())


def test_barrels_blow_up_in_a_chain():
    async def go():
        r, (a,) = _room("factory")
        r.phase = "wave"
        bid, pos = next(iter(r.barrels.items()))
        zb = Zombie(3, "brute", (pos[0] + 1.0, pos[1], pos[2]), 1)
        r.zombies = {zb.id: zb}
        other = next((k for k, v in r.barrels.items() if k != bid and math.dist(v, pos) < D.BARREL["radius"] * 0.8), None)
        a.pos = [pos[0], pos[1], pos[2] + 6] if r.map.ground(pos[0], pos[2] + 6) <= pos[1] + 0.5 else a.pos
        o = [a.pos[0], a.eye, a.pos[2]]
        v = [pos[0] - o[0], pos[1] + 0.5 - o[1], pos[2] - o[2]]
        n = math.sqrt(sum(x * x for x in v))
        hp = zb.hp
        r.give(a, "ak")
        r.fire_kind(a, dict(D.W["ak"], dmg=30), o, [x / n for x in v]) if r.map.wall_dist(o, [x / n for x in v], n) >= n - 0.4 else r.blow_barrel(bid, a)
        assert bid not in r.barrels and (zb.id not in r.zombies or zb.hp < hp)
        assert any(f[0] == "pg" and f[1] == bid for f in r.fx)
        if other:
            assert other not in r.barrels
        r.start_run(time.monotonic())
        assert bid in r.barrels                                               # whole again in a new run
    asyncio.run(go())


def test_hazards():
    async def go():
        r, (a,) = _room("lab")
        r.phase = "wave"
        cell = next((c + 0.5, rr + 0.5) for rr, row in enumerate(r.map.rows) for c, ch in enumerate(row) if ch == "x")
        a.pos = [cell[0], r.map.ground(*cell), cell[1]]
        hp = a.hp + a.armor
        t = time.monotonic()
        for i in range(30):
            r.hazards(t + i * 0.07, 0.07)
        assert a.hp + a.armor < hp
        r2, (b,) = _room("metro")
        r2.phase = "wave"
        cell = next((c + 0.5, rr + 0.5) for rr, row in enumerate(r2.map.rows) for c, ch in enumerate(row) if ch == "e")
        zb = Zombie(4, "walker", (cell[0], 0, cell[1]), 1)
        r2.zombies = {zb.id: zb}
        for i in range(30):
            zb.pos = [cell[0], 0, cell[1]]
            r2.hazards(t + i * 0.07, 0.07)
        assert zb.id not in r2.zombies or zb.hp < zb.max
    asyncio.run(go())


def test_doors_stop_zombies():
    async def go():
        r, (a,) = _room("factory")
        r.phase = "wave"
        pair = [b for b in r.builds.values() if b["k"] == "door" and b["cell"][0] == 27]
        door = pair[0]
        zb = Zombie(6, "walker", (door["pos"][0], 0, door["pos"][2] + 1.2), 1)
        r.zombies = {zb.id: zb}
        r.build_field()
        hp = sum(b["hp"] for b in pair)
        t = time.monotonic()
        for i in range(80):
            r.move_zombies(t + i * 0.07, 0.07)
        assert sum(b["hp"] for b in pair) < hp and zb.pos[2] > 27.0                            # it is still outside, breaking the door
    asyncio.run(go())
