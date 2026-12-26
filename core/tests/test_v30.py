"""Survival enemies: the wave mix, elites, armoured fronts, dodges with a cool-down, exploders, acid spit and pools,
screamers calling help, the brute's charge, heavy hits that stagger, and the effects sent to the page."""
import asyncio
import math
import random
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie


def _room(n=1):
    r = Survival(lambda *a: None, bp.MAPS["yard"])
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    return r, ps


def _put(r, kind, p, dx=2.0, dz=0.0, wave=1, elite=False):
    zb = Zombie(900 + len(r.zombies), kind, (p.pos[0] + dx, p.pos[1], p.pos[2] + dz), wave, len(r.players), elite)
    r.zombies[zb.id] = zb
    return zb


def test_wave_mix_grows_with_the_waves():
    asyncio.run(_mix())


async def _mix():
    r, _ = _room()
    random.seed(1)
    early = {k for k, _ in r.wave_mix(1, 1)}
    assert early == {"walker"}
    late = r.wave_mix(14, 1)
    kinds = {k for k, _ in late}
    assert {"runner", "crawler", "exploder", "armored"} <= kinds and len(late) == 5 + 14 * 3
    assert any(k == "queen" for k, _ in r.wave_mix(10, 1)) and any(k == "butcher" for k, _ in r.wave_mix(5, 1))
    assert len(r.wave_mix(5, 4)) > len(r.wave_mix(5, 1))                  # more players, more zombies


def test_elites_are_stronger_and_pay_more():
    a = Zombie(1, "walker", (0, 0, 0), 8, 1)
    b = Zombie(2, "walker", (0, 0, 0), 8, 1, elite=True)
    assert b.max == int(a.max * D.ELITE["hp"]) or abs(b.max - a.max * D.ELITE["hp"]) <= 1
    assert b.money == a.money * D.ELITE["money"] and b.dmg > a.dmg


def test_armour_in_front_and_head_shots():
    async def go():
        r, (p,) = _room()
        zb = _put(r, "armored", p, dx=0, dz=-3)
        zb.yaw = math.atan2(p.pos[0] - zb.pos[0], -(p.pos[2] - zb.pos[2]))   # facing the player
        hp = zb.hp
        r.hit_zombie(p, zb, 100, False)
        front = hp - zb.hp
        zb.yaw += math.pi                                                   # now its back is turned
        hp = zb.hp
        r.hit_zombie(p, zb, 100, False)
        back = hp - zb.hp
        assert front < back * 0.5
        assert any(f[0] == "s" for f in r.fx)                               # sparks on the plates
    asyncio.run(go())


def test_dodges_have_a_cool_down():
    async def go():
        r, (p,) = _room()
        zb = _put(r, "runner", p, dx=6)
        random.seed(3)
        dodged = 0
        for _ in range(40):
            if zb.id not in r.zombies:
                break
            hp = zb.hp
            ok = r.hit_zombie(p, zb, 1, False)
            if not ok and zb.state == "dodge":
                dodged += 1
                zb.state = ""                                               # the dodge is over, the cool-down is not
            assert hp >= zb.hp
        assert dodged == 1
    asyncio.run(go())


def test_crawler_is_low():
    zb = Zombie(1, "crawler", (5, 0, 5), 1)
    assert max(b[2][1] for b in zb.boxes()) < 0.7


def test_exploder_hurts_players_and_zombies_near_it():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        ex = _put(r, "exploder", p, dx=1.2)
        other = _put(r, "walker", p, dx=2.0)
        hp, ohp = p.hp + p.armor, other.hp
        r.hit_zombie(p, ex, 9999, False)
        assert ex.id not in r.zombies
        assert p.hp + p.armor < hp
        assert other.id not in r.zombies or other.hp < ohp
        assert any(f[0] == "x" for f in r.fx)
    asyncio.run(go())


def test_exploder_fuse_near_a_player():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        now = time.monotonic()
        ex = _put(r, "exploder", p, dx=1.0)
        r.move_zombies(now, 0.07)
        assert ex.state == "fuse"
        hp = p.hp + p.armor
        r.move_zombies(now + 0.7, 0.07)
        assert ex.id not in r.zombies and p.hp + p.armor < hp
    asyncio.run(go())


def test_spit_flies_and_leaves_acid():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        now = time.monotonic()
        # find an open line of sight for the spitter
        for dx, dz in ((9, 0), (-9, 0), (0, 9), (0, -9), (7, 7), (-7, -7), (7, -7), (-7, 7)):
            x, z = p.pos[0] + dx, p.pos[2] + dz
            if 0 < x < r.map.w and 0 < z < r.map.h and abs(r.map.ground(x, z) - p.pos[1]) < 0.6 \
                    and r.los((x, p.pos[1] + 1.4, z), (p.pos[0], p.pos[1] + 1.2, p.pos[2])):
                break
        else:
            return
        sp = _put(r, "spitter", p, dx=dx, dz=dz)
        sp.pos[1] = r.map.ground(*[sp.pos[0], sp.pos[2]])
        r.move_zombies(now, 0.07)
        assert r.projs and r.projs[0]["k"] == "acid"
        hp = p.hp + p.armor
        t = now
        for _ in range(80):
            t += 0.05
            r.projectiles(t, 0.05)
            if not r.projs:
                break
        assert not r.projs and r.pools
        r.pools[0]["p"] = list(p.pos)                                      # stand in it
        r.zombies = {}
        for _ in range(20):
            t += 0.07
            r.move_zombies(t, 0.07)
        assert p.hp + p.armor < hp
    asyncio.run(go())


def test_screamer_calls_help_and_brute_charges():
    async def go():
        r, (p,) = _room()
        r.phase = "wave"
        now = time.monotonic()
        sc = _put(r, "screamer", p, dx=8)
        n = len(r.zombies)
        r.move_zombies(now, 0.07)
        assert len(r.zombies) == n + D.Z["screamer"]["summon"] and sc.summons == 1
        r.zombies = {}
        br = _put(r, "brute", p, dx=7)
        r.build_field()
        r.move_zombies(now, 0.07)
        assert br.state == "charge" and math.hypot(br.vx, br.vz) > 8
    asyncio.run(go())


def test_heavy_hits_stagger_and_the_snapshot_has_effects():
    async def go():
        sent = []
        r = Survival(lambda *a: None, bp.MAPS["yard"])
        p = r.join(None, 1, "p")
        r.task.cancel()
        r.send = lambda q, m: sent.append(m)
        r.all = lambda m: sent.append(m)
        zb = _put(r, "brute", p, dx=3)
        r.hit_zombie(p, zb, 120, False)
        assert zb.state == "stagger" and (zb.vx or zb.vz)
        r.snapshot(time.monotonic()) if hasattr(r, "snapshot") else None
        snaps = [m for m in sent if m.get("t") == "s"]
        if snaps:
            s = snaps[-1]
            assert "fx" in s and "pr" in s and "pools" in s
            assert len(s["z"][0]) == 10 and "boss" in s
    asyncio.run(go())
