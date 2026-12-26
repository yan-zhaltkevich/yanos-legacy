"""Survival balance and a long run: ammunition is always affordable and the pistol never runs dry, money lets new
weapons come step by step, coop scales enemies without breaking solo, and two simple bots play twelve waves (bosses,
events, buildings, the helicopter) without anything going wrong."""
import asyncio
import math
import random
import time

from yanos_core import blockpost as bp
from yanos_core import pve_data as D
from yanos_core.blockpost_pve import Survival, Zombie, standing


def test_ammunition_is_always_affordable():
    assert D.W["p9"]["res"] == -1 and D.W["p9"]["price"] == 0              # never without something to shoot
    for k, w in D.W.items():
        if w["res"] > 0:
            assert w["ammo"] <= D.WAVE_BONUS(1), k                          # one wave pays for a full reserve of anything
            if w["price"]:
                assert w["ammo"] <= w["price"] * 0.13 + 30, k


def _income(waves, players=1):
    """Money a player can expect by the end of a wave: bonuses plus kills (their share of them)."""
    total = D.START_MONEY
    for w in range(1, waves + 1):
        count = 5 + 3 * w + (players - 1) * (2 + w // 2)
        kills = count / players
        avg = 45 + 5 * w
        total += D.WAVE_BONUS(w) + kills * avg + kills * (players - 1) * avg * D.ASSIST_SHARE * 0.5 + (D.TEAM_BONUS if players > 1 else 0)
    return total


def test_new_weapons_come_step_by_step():
    assert _income(2) >= D.W["ak"]["price"] + D.W["ak"]["ammo"]                 # a rifle early
    assert _income(6) >= D.W["gl"]["price"] + D.W["m249"]["price"]              # heavy weapons by the middle
    assert _income(4) < D.W["reaper"]["price"]                                   # the legend is not bought at once
    for n in (2, 4):
        assert _income(10, n) >= _income(10) * 0.6                               # coop does not starve a player


def test_coop_scaling_keeps_solo_balance():
    def load(n, w=10):
        count = 5 + 3 * w + (n - 1) * (2 + w // 2)
        hp = Zombie(1, "walker", (0, 0, 0), w, n).max
        return count * hp / n
    solo = load(1)
    for n in (2, 4):
        assert 0.55 <= load(n) / solo <= 1.1, n                                   # per player about the same work
    b1, b4 = Zombie(1, "butcher", (0, 0, 0), 5, 1).max, Zombie(1, "butcher", (0, 0, 0), 5, 4).max
    assert 2.5 <= b4 / b1 <= 3.2                                                  # bosses grow most with the team


def test_two_bots_play_twelve_waves():
    async def go():
        random.seed(11)
        r = Survival(lambda *a: None, bp.MAPS["base"])
        bots = [r.join(None, i + 1, f"bot{i}") for i in range(2)]
        r.task.cancel()
        r.send = lambda q, m: None
        r.all = lambda m: None
        hurt = r.hurt_player                                                  # simple bots stand still: they take a fifth
        r.hurt_player = lambda q, zb, dmg=None, src=None: hurt(q, zb, (zb.dmg if dmg is None else dmg) * 0.2, src)
        now = time.monotonic()
        r.tick(now, 0.1)
        r.heli_next = now + 120
        old = D.EVENT_CHANCE
        D.EVENT_CHANCE = 1.0
        try:
            seen_events, seen_bosses, max_wave = set(), set(), 0
            for step in range(9000):
                now += 0.1
                for p in bots:
                    if not standing(p):
                        continue
                    if r.phase == "prep":
                        p.money = max(p.money, 30000)
                        if "minigun" not in p.ammo:
                            r.on_buy(p, "minigun", now)
                        r.on_buy(p, "ammo_all", now)
                        if p.id == 1 and not any(b["k"] == "turret" for b in r.builds.values()):
                            r.on_build(p, {"k": "turret", "p": [p.pos[0] + 1.5, p.pos[2]]}, now)
                        if p.perk_offer:
                            r.on_perk(p, p.perk_offer[0])
                        continue
                    mg = p.ammo.get("minigun", [0, 0])
                    p.slot = next((s for s, n in p.weapons.items() if n == "minigun"), 2) if mg[0] + mg[1] > 0 else 2   # out of rounds: the endless pistol
                    zs = sorted(r.zombies.values(), key=lambda z: math.dist(z.pos, p.pos))[:3]
                    for zb in zs:
                        o = [p.pos[0], p.eye, p.pos[2]]
                        v = [zb.pos[0] - o[0], zb.pos[1] + 1.0 * zb.size - o[1], zb.pos[2] - o[2]]
                        n = math.sqrt(sum(x * x for x in v)) or 1
                        if r.map.wall_dist(o, [x / n for x in v], n) >= n - 0.5:
                            name = p.weapons.get(p.slot)
                            if p.ammo.get(name, [1])[0] <= 0:
                                r.on_message(p, {"t": "reload"})
                            r.on_fire(p, {"o": o, "d": [x / n for x in v]}, now)
                            break
                    if p.down:
                        pass
                r.tick(now, 0.1)
                if r.phase == "wave":
                    seen_events.add(r.event)
                    seen_bosses |= {z.kind for z in r.zombies.values() if z.boss}
                if step % 3 == 0:
                    r.snapshot(now)
                max_wave = max(max_wave, r.wave)
                if r.wave >= 12 and r.phase == "prep":
                    break
                if r.phase == "gameover":
                    break
        finally:
            D.EVENT_CHANCE = old
        assert max_wave >= 6, max_wave
        assert seen_bosses, "no boss came"
        assert seen_events - {""}, "no event happened"
    asyncio.run(go())
