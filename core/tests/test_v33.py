"""Survival progression: the player level kept between runs (locks and unlocks), perks after every third wave,
weapon modifications, totals for Game Center achievements."""
import asyncio
import random
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Profiles, Survival, Zombie, spec
from yanos_core.db import DB
from yanos_core.games import ACHIEVEMENTS


def _room(n=1, db=None, stats=None):
    db = db or DB(":memory:")
    r = Survival(lambda *a: None, bp.MAPS["yard"], (lambda *a: stats.append(a)) if stats is not None else None, Profiles(db))
    ps = [r.join(None, i + 1, f"p{i}") for i in range(n)]
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    for q in ps:
        q.pos = [22.5, 0.0, 2.5]
    return r, ps, db


def _end_wave(r, w):
    r.wave = w - 1
    r.phase, r.phase_end = "prep", 0
    r.tick(time.monotonic(), 0.07)
    r.queue, r.zombies = [], {}
    r.tick(time.monotonic(), 0.07)


def test_level_locks_and_unlocks_and_is_kept():
    async def go():
        sent = []
        r, (a,), db = _room()
        r.send = lambda q, m: sent.append(m)
        now = time.monotonic()
        assert r.level(a) == 1
        a.money = 20000
        r.on_buy(a, "scar", now)
        assert "scar" not in a.ammo                                            # level 5
        r.on_buy(a, "ak", now)
        assert "ak" in a.ammo
        r.on_buy(a, "cls:tank", now)
        assert a.cls == "assault"                                              # level 4
        r.gain(a, 2000)
        assert r.level(a) >= 5 and any(m.get("t") == "levelup" and "w:scar" in m["open"] for m in sent)
        r.on_buy(a, "cls:tank", now)
        assert a.cls == "tank"
        r.save(a)
        r2, (b,), _ = _room(db=db)
        assert b.xp == a.xp and r2.level(b) == r.level(a)                      # kept between runs
    asyncio.run(go())


def test_wave_experience_and_perks():
    async def go():
        r, (a,), db = _room()
        _end_wave(r, 3)
        assert a.xp >= D.XP["wave"] * 3 and len(a.perk_offer) == 3
        assert Profiles(db).load(a.uid)["xp"] == a.xp                          # saved at the end of a wave
        offer = list(a.perk_offer)
        base = spec(a, "p9")["dmg"]
        a.perk_offer = ["dmg", "maxhp", "leech"]
        r.on_message(a, {"t": "perk", "k": "dmg"})
        assert a.perks == {"dmg": 1} and spec(a, "p9")["dmg"] > base and a.perk_offer == []
        a.perk_picks, a.perk_offer = 1, ["maxhp"]
        mx = a.max_hp
        r.on_perk(a, "maxhp")
        assert a.max_hp == mx + D.PERKS["maxhp"]
        a.perk_picks, a.perk_offer = 1, ["leech"]
        r.on_perk(a, "leech")
        a.hp = 50
        zb = Zombie(9, "walker", (a.pos[0], 0, a.pos[2] + 3), 1)
        r.zombies[zb.id] = zb
        r.hit_zombie(a, zb, 10 ** 5, False)
        assert a.hp == 50 + D.PERKS["leech"]
        assert offer and all(k in D.PERKS for k in offer)
    asyncio.run(go())


def test_modifications():
    async def go():
        r, (a,), _ = _room()
        r.gain(a, 10 ** 6)                                                     # everything open
        now = time.monotonic()
        a.money = 50000
        r.on_buy(a, "ak", now)
        mag, reload = spec(a, "ak")["mag"], spec(a, "ak")["reload"]
        for m in ("mag", "fast", "ap", "crit", "fire", "shock"):
            r.on_buy(a, f"mod:ak:{m}", now)
        w = spec(a, "ak")
        assert w["mag"] == round(mag * 1.5) and w["reload"] < reload and w["ap"] and w["pierce"] == 2 and w["crit"] >= 0.1 and w["fire"] and w["shock"] >= 0.2
        money = a.money
        r.on_buy(a, "mod:ak:mag", now)                                         # once each
        assert a.money == money
        r.on_buy(a, "mod:knife:mag", now)                                      # melee: only crit and fire
        assert "mag" not in (a.winfo.get("knife", {}).get("mods") or [])
        r.on_buy(a, "mod:knife:fire", now)
        assert "fire" in a.winfo["knife"]["mods"]
        a.slot = next(s for s, n in a.weapons.items() if n == "ak")
        zb = Zombie(9, "brute", (a.pos[0], 0, a.pos[2] + 3), 1)
        r.zombies[zb.id] = zb
        r.hit_zombie(a, zb, 10, False)
        assert zb.burn_until > time.monotonic()                                # fire rounds
        random.seed(5)
        crits = 0
        for _ in range(200):
            zb.hp = zb.max
            hp = zb.hp
            r.hit_zombie(a, zb, 10, False)
            crits += (hp - zb.hp) > 15
        assert 10 < crits < 120
    asyncio.run(go())


def test_mod_needs_level():
    async def go():
        r, (a,), _ = _room()
        a.money = 50000
        r.on_buy(a, "ak", time.monotonic())
        r.on_buy(a, "mod:ak:shock", time.monotonic())
        assert "shock" not in (a.winfo["ak"].get("mods") or [])
    asyncio.run(go())


def test_totals_for_achievements():
    async def go():
        stats = []
        r, (a, b), _ = _room(2, stats=stats)
        r.phase, r.wave = "wave", 5
        boss = Zombie(77, "butcher", (a.pos[0], 0, a.pos[2] + 5), 5, 2)
        r.zombies[boss.id] = boss
        r.hit_zombie(a, boss, 10 ** 7, False)
        boards = {s[1] for s in stats}
        assert {"bosses", "boss_butcher"} <= boards
        r.hurt_player(b, None, 999)
        for i in range(14):
            r.on_use(a, time.monotonic() + i * 0.25)
        assert any(s[1] == "revives" for s in stats)
        r.save(a)
        assert any(s[1] == "zkills" and s[2] >= 1 for s in stats)
        for k in ("bp_boss1", "bp_boss10", "bp_colossus", "bp_zk1000", "bp_revive10", "bp_legend", "bp_lvl10", "bp_lvl30"):
            assert ACHIEVEMENTS[k][0] == "blockpost"
    asyncio.run(go())
