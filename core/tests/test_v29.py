"""Survival economy: the endless pistol, ammunition packs, weapon slots, shared rewards, wave bonuses, the ammo crate."""
import asyncio
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie


def _room():
    r = Survival(lambda *a: None, bp.MAPS["yard"])
    a, b = r.join(None, 1, "aa"), r.join(None, 2, "bb")
    r.task.cancel()
    r.tick(time.monotonic(), 0.07)
    return r, a, b


def test_shop_ammo_and_the_endless_pistol():
    async def go():
        r, a, _ = _room()
        now = time.monotonic()
        assert r.phase == "prep" and a.weapons[2] == "p9" and a.ammo["p9"][1] == -1
        a.ammo["p9"][0] = 0
        r.on_message(a, {"t": "reload"})
        r.tick(now + 2, 0.07)
        assert a.ammo["p9"][0] == D.W["p9"]["mag"]                    # never runs dry
        a.money = 5000
        r.on_buy(a, "ak", now); r.on_buy(a, "pump", now)
        assert a.weapons[1] == "ak" and a.weapons[5] == "pump" and a.money == 5000 - 1400 - 1000
        a.ammo["ak"][1] = 0; a.ammo["pump"][1] = 3
        money = a.money
        r.on_buy(a, "ammo:ak", now)
        assert a.ammo["ak"][1] == D.W["ak"]["res"] and a.money == money - D.W["ak"]["ammo"]
        money = a.money
        r.on_buy(a, "ammo_all", now)
        assert a.ammo["pump"][1] == D.W["pump"]["res"] and a.money == money - int(D.W["pump"]["ammo"] * 0.85)
        a.slot = 1
        r.on_buy(a, "scar", now)                                      # both main slots are taken: the one in hand is replaced
        assert a.weapons[1] == "scar" and "ak" not in a.ammo
    asyncio.run(go())


def test_rewards_shares_and_wave_bonuses():
    async def go():
        r, a, b = _room()
        now = time.monotonic()
        r.tick(now + 26, 0.07)
        assert r.phase == "wave"
        zb = Zombie(999, "walker", (a.pos[0] + 2, a.pos[1], a.pos[2]), 1, 2)
        r.zombies[zb.id] = zb
        ma, mb = a.money, b.money
        r.hit_zombie(b, zb, 30, False)
        r.hit_zombie(a, zb, 9999, False)
        reward = zb.money + 5
        assert a.money == ma + reward and b.money == mb + int(reward * D.ASSIST_SHARE)
        r.queue, r.zombies = [], {}
        ma = a.money
        r.tick(now + 27, 0.07)                                        # the wave is over
        assert r.phase == "prep" and a.money == ma + D.WAVE_BONUS(1) + D.TEAM_BONUS + D.FLAWLESS_BONUS
    asyncio.run(go())


def test_ammo_crate_every_third_wave():
    async def go():
        r, a, b = _room()
        now = time.monotonic()
        r.wave = 2
        r.tick(now + 26, 0.07)
        r.queue, r.zombies = [], {}
        r.tick(now + 27, 0.07)
        crate = next(i for i, it in r.pickups.items() if it["kind"] == "ammo_crate")
        a.money = 9000; r.on_buy(a, "uzi", now + 27); a.ammo["uzi"][1] = 0
        a.pos = list(r.pickups[crate]["pos"])
        r.pickups[crate]["takers"].discard(a.id)                      # (it may have been taken already while standing there)
        r.pick_up(now + 27)
        assert a.ammo["uzi"][1] == D.W["uzi"]["res"] and crate in r.pickups          # the crate stays for the others
    asyncio.run(go())
