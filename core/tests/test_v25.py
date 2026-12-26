"""Blockpost: every map can be played (spawns reach the site, zombies reach the players), and survival works."""
import asyncio
import math
import time
from collections import deque

from yanos_core import blockpost as bp
from yanos_core.blockpost_pve import Survival


def _reach(m, start, step=1):
    seen, q = {start}, deque([start])
    while q:
        r, c = q.popleft()
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if (nr, nc) in seen or not (0 <= nr < m.h and 0 <= nc < m.w) or m.rows[nr][nc] == "#":
                continue
            if bp.cell_h(m.rows[nr][nc]) - bp.cell_h(m.rows[r][c]) > step:
                continue
            seen.add((nr, nc)); q.append((nr, nc))
    return seen


def test_every_map_can_be_played():
    for key, m in bp.MAPS.items():
        assert len({len(r) for r in m.rows}) == 1, key
        assert m.spawns["t"] and m.spawns["ct"] and m.zombie_spawns, key
        for team in (("t", "ct") if key in bp.PVP_MAPS else ()):            # survival-only maps have no bomb site
            x, z = m.spawns[team][0]
            cells = _reach(m, (int(z), int(x)))
            assert any(m.rows[r][c] == "a" for r, c in cells), (key, team)
            x2, z2 = m.spawns["ct" if team == "t" else "t"][0]
            assert (int(z2), int(x2)) in cells, (key, "spawns not connected")
        cx, cz = m.spawns["ct"][0]
        for zx, zz in m.zombie_spawns:
            assert (int(cz), int(cx)) in _reach(m, (int(zz), int(zx))), (key, "a zombie spawn is closed in")


def test_survival_waves_zombies_and_drops():
    async def go():
        got = []
        r = Survival(lambda uid, wave, won: got.append((uid, wave)), bp.MAPS["yard"])
        a = r.join(None, 1, "aa")
        r.task.cancel()
        t0 = time.monotonic()
        r.tick(t0, 0.07)
        assert r.phase == "prep" and a.alive and a.team == "ct"
        r.on_buy(a, "armor", t0)
        assert a.armor == 50                                    # buying anywhere between waves (+50 armour)
        r.tick(t0 + 26, 0.07)
        assert r.phase == "wave" and r.wave == 1 and r.queue
        now = t0 + 26
        for _ in range(60):                                     # zombies come out one after another
            now += 0.5
            r.tick(now, 0.07)
        assert r.zombies
        zb = next(iter(r.zombies.values()))
        start = math.dist((zb.pos[0], zb.pos[2]), (a.pos[0], a.pos[2]))
        for _ in range(40):
            now += 0.07
            r.move_zombies(now, 0.07)
        assert math.dist((zb.pos[0], zb.pos[2]), (a.pos[0], a.pos[2])) < start     # they walk toward the player
        # a shot at the head of a zombie standing in the open kills it and pays
        side = 1 if a.pos[0] < 25 else -1                       # along the spawn, inside the yard
        for other in list(r.zombies.values()):
            if other is not zb:
                other.pos = [3.5, 0.0, 26.5]
        zb.pos = [a.pos[0] + 2.5 * side, a.pos[1], a.pos[2]]
        zb.hp = 10
        money = a.money
        r.on_fire(a, {"o": [a.pos[0], a.eye, a.pos[2]], "d": [side, (zb.pos[1] + 1.6 - a.eye) / 2.5, 0]}, now + 1)
        assert zb.id not in r.zombies and a.money > money and a.kills == 1
        # a drop next to the player is picked up
        a.hp = 50
        r.pickups[99] = {"kind": "medkit", "pos": list(a.pos), "until": time.monotonic() + 30}
        r.pick_up(now)
        assert a.hp == 95 and 99 not in r.pickups
        # zombies hit; when everyone is down the run ends and the wave is recorded
        for zb in r.zombies.values():
            zb.pos = [a.pos[0] + 0.5, a.pos[1], a.pos[2]]
            zb.dmg = 500
        r.tick(now + 30, 0.07)
        assert not a.alive
        r.tick(now + 30.1, 0.07)
        assert r.phase == "gameover" and got == [(1, 1)]
    asyncio.run(go())
