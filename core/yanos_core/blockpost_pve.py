"""Blockpost survival: everybody together against waves of zombies (1-4 players, up to 10 can join).

The content (weapons, enemies, bosses, classes, perks, buildings, events, skins) is in pve_data.py, the survival maps
in pve_maps.py; here are the rules. Zombies live on the server: they walk distance fields toward the nearest player
(around buildings when they can, through them when they cannot), dodge, charge, spit, explode and call help; a boss
comes every fifth wave. Players buy, build, pick a class and perks, lift each other, and keep their level and skins
between runs. Effects for the page are collected each moment and sent with the next snapshot.
"""
from __future__ import annotations

import json
import math
import random
import time
from collections import deque

from . import pve_data as D
from .blockpost import UNIT, GameMap, Player, Room, cell_h, ray_box

PREP, FIRST_PREP, OVER_WAIT = 35.0, 25.0, 10.0
BUY_GRACE = 20.0                # the shop stays open this long into a wave
MAX_ALIVE = 40                      # zombies on the map at once (the rest wait their turn)
CRATES = ("supply", "stash", "ammo_crate")      # shared crates: everyone takes from them once
CRATE_RANGE = 1.8
DROPS = [("medkit", 30), ("ammo", 30), ("money", 20), ("armor", 12), ("damage", 7), ("rapid", 7), ("maxhp", 2)]
BOOST_TIME = 20.0
RARITY = D.RARITY_DMG


class Zombie:
    """An enemy: its kind's numbers made stronger by the wave and the number of players; a few states for behaviour."""

    def __init__(self, zid: int, kind: str, pos, wave: int, players: int = 1, elite: bool = False):
        c = D.Z[kind]
        boss = bool(c.get("boss"))
        k = (1 + 0.06 * (wave - 1)) * (1 + 0.65 * (players - 1)) if boss else (1 + 0.13 * (wave - 1)) * (1 + 0.2 * (players - 1))
        self.id, self.kind, self.pos, self.yaw, self.elite = zid, kind, list(pos), 0.0, elite
        e = D.ELITE if elite else {"hp": 1, "dmg": 1, "speed": 1, "money": 1}
        self.hp = self.max = int(c["hp"] * k * e["hp"])
        self.speed = min(c["speed"] * (1 + 0.025 * (wave - 1)), c["speed"] * 1.6) * e["speed"]
        self.dmg = int(c["dmg"] * (1 + 0.06 * (wave - 1)) * e["dmg"])
        self.rate, self.size, self.money = c["rate"], c["size"] * (1.12 if elite else 1), int(c["money"] * e["money"])
        self.armor = min(0.45, 0.02 * (wave - 1))       # the share of every hit the zombie's armour takes
        self.c = c
        self.last_hit = 0.0
        self.hurt_by: dict[int, float] = {}               # player id -> when they last hurt it (for shared rewards)
        self.state, self.state_until = "", 0.0            # charge / dodge / fuse / stagger / leap / spit
        self.cd = 0.0                                     # the next time its ability is ready
        self.dodge_cd = 0.0
        self.vx = self.vz = 0.0                          # a push (knock-back, a dash)
        self.summons = 0
        self.front = c.get("front", 0)                   # armour plates in front (a share of damage they take)
        self.boss, self.phase, self.cds = boss, 0, {}    # bosses: the phase (0, 1, 2) and the cool-downs of attacks
        self.burn_until, self.burn_dps, self.burn_by, self.burn_acc = 0.0, 0.0, 0, 0.0
        self.shock_until = 0.0

    def boxes(self):
        x, y, z = self.pos
        s = self.size
        if self.c.get("low"):                            # a crawler: long and low
            return [("head", (x - 0.16 * s, y + 0.2, z - 0.16 * s), (x + 0.16 * s, y + 0.55, z + 0.16 * s)),
                    ("body", (x - 0.35 * s, y, z - 0.35 * s), (x + 0.35 * s, y + 0.45, z + 0.35 * s))]
        out = [("head", (x - 0.17 * s, y + 1.45 * s, z - 0.17 * s), (x + 0.17 * s, y + 1.8 * s, z + 0.17 * s)),
               ("body", (x - 0.3 * s, y, z - 0.3 * s), (x + 0.3 * s, y + 1.45 * s, z + 0.3 * s))]
        if self.boss:                                    # the weak zone sticks out of the body: on the back, or a sac in front
            fx, fz = math.sin(self.yaw), -math.cos(self.yaw)
            k = 0.36 if self.c["weak"] == "sac" else -0.36
            cx, cz, cy = x + fx * k * s, z + fz * k * s, y + (1.0 if self.c["weak"] == "sac" else 1.15) * s
            h = 0.15 * s
            out.insert(0, ("weak", (cx - h, cy - h, cz - h), (cx + h, cy + h, cz + h)))
        return out


def rarity(p: Player, name: str) -> str:
    return p.winfo.get(name, {}).get("rarity") or D.W[name].get("rar", "common")


def mods(p: Player, name: str) -> list:
    return p.winfo.get(name, {}).get("mods") or []


def spec(p: Player, name: str) -> dict:
    """A weapon's numbers for this player: the base, made stronger by its rarity, the class, perks and modifications."""
    w = dict(D.W[name])
    perks = getattr(p, "perks", {})
    md = mods(p, name)
    w["dmg"] = w["dmg"] * RARITY.get(rarity(p, name), 1.0) * D.CLASSES[getattr(p, "cls", D.DEFAULT_CLASS)]["dmg"] * (1 + D.PERKS["dmg"] * perks.get("dmg", 0))
    w["reload"] = w["reload"] * (1 - D.PERKS["reload"] * perks.get("reload", 0)) * (0.65 if "fast" in md else 1)
    if "mag" in md and w["mag"]:
        w["mag"] = math.ceil(w["mag"] * 1.5)
    if "ap" in md:
        w["ap"], w["pierce"] = 0.6, w.get("pierce", 1) + 1
    w["crit"] = D.PERKS["crit"] * perks.get("crit", 0) + (0.1 if "crit" in md else 0)
    w["shock"] = D.PERKS["shock"] * perks.get("shock", 0) + (0.2 if "shock" in md else 0)
    w["fire"] = "fire" in md
    return w


class Profiles:
    """The player level of survival, kept between runs (experience and a few totals)."""

    def __init__(self, db):
        self.db = db

    def load(self, uid: int) -> dict:
        rows = self.db._q("SELECT xp, data FROM pve_profile WHERE tg_id=?", (uid,))
        if not rows:
            return {"xp": 0, "data": {}}
        try:
            data = json.loads(rows[0][1] or "{}")
        except ValueError:
            data = {}
        return {"xp": int(rows[0][0]), "data": data}

    def add(self, uid: int, xp: int, data: dict | None = None) -> None:
        old = self.load(uid)
        merged = dict(old["data"])
        for k, v in (data or {}).items():
            merged[k] = merged.get(k, 0) + v if isinstance(v, (int, float)) else v
        self.db._q("INSERT INTO pve_profile(tg_id, xp, data, updated) VALUES (?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET xp=xp+excluded.xp, "
                   "data=excluded.data, updated=excluded.updated", (uid, int(xp), json.dumps(merged), int(time.time())))


def standing(p: Player) -> bool:
    """On their feet: alive and not fallen waiting for help."""
    return p.alive and not getattr(p, "down", False)


class Survival(Room):
    mode = "pve"

    def __init__(self, record, gmap: GameMap, stat=None, profiles: Profiles | None = None):
        super().__init__(record, gmap)
        self.stat = stat or (lambda *a, **k: None)        # (uid, board, value, add) -> Game Center boards and achievements
        self.profiles = profiles
        self.wave = 0
        self.zombies: dict[int, Zombie] = {}
        self.queue: list[str] = []
        self.next_z = 1
        self.spawn_at = 0.0
        self.pickups: dict[int, dict] = {}
        self.next_pick = 1
        self.field: list[list[int]] | None = None
        self.field_at = 0.0
        self.best = 0
        self.fell_this_wave = False
        self.projs: list[dict] = []                      # flying shots (acid spit, later grenades, plasma, cleavers)
        self.pools: list[dict] = []                      # acid on the ground
        self.fx: list = []                               # effects for the page, sent with the next snapshot
        self.builds: dict[int, dict] = {}                # barricades, turrets, traps
        self.bcell: dict[tuple[int, int], dict] = {}     # (row, column) -> the building there
        self.next_b = 1
        self.field2: list[list[int]] | None = None       # the distance field through buildings (when there is no way around)
        self.event = ""                                  # this wave's event: horde, generator, blackout, hunt, final
        self.heli: dict | None = None                    # the support helicopter while it is here
        self.heli_next = self.supply_next = 0.0
        self.gen: dict | None = None                     # the generator to defend (a building nobody owns)
        self.gfield: list[list[int]] | None = None
        self.hunt_id = 0

    # ---- players ----
    def kit(self, p: Player) -> None:
        """The starting kit: the endless pistol and a knife."""
        p.weapons, p.ammo, p.winfo = {2: "p9", 3: "knife"}, {"p9": [D.W["p9"]["mag"], -1], "knife": [0, 0]}, {}
        p.slot, p.nades = 2, 1
        p.weapons[4] = "he"
        p.armor, p.helmet = 0, False

    def join(self, ws, uid: int, nick: str):
        p = super().join(ws, uid, nick)
        if p:
            p.team = "ct"
            p.boost, p.max_hp, p.money = {}, 100, D.START_MONEY
            p.hurt_wave, p.hs_streak = False, 0
            p.cls, p.hp_bonus, p.ab_cd = D.DEFAULT_CLASS, 0, 0.0
            p.down, p.down_until = False, 0.0
            p.rev, p.rep_last = {"t": 0, "prog": 0.0, "last": 0.0}, 0.0
            p.perks, p.perk_offer, p.perk_picks = {}, [], 0
            prof = self.profiles.load(uid) if self.profiles else {"xp": 0, "data": {}}
            p.xp = p.xp_saved = prof["xp"]
            p.zkills, p.kills_total = 0, int(prof["data"].get("kills", 0))
            p.wskins = set(prof["data"].get("wskins", [])) if self.profiles else set(D.WSKINS)
            p.wskin = prof["data"].get("wskin", "") if prof["data"].get("wskin", "") in p.wskins else ""
            if self.level(p) >= 5:
                self.unlock_skin(p, "carbon", quiet=True)
            if self.level(p) < D.CLASS_LVL[p.cls]:
                p.cls = D.DEFAULT_CLASS
            self.apply_class(p)
            self.kit(p)
            if self.phase in ("warmup", "prep"):
                self.spawn(p)
        return p

    def teams_ready(self) -> bool:
        return bool(self.players)

    def apply_class(self, p: Player) -> None:
        p.max_hp = D.CLASSES[p.cls]["hp"] + p.hp_bonus + D.PERKS["maxhp"] * getattr(p, "perks", {}).get("maxhp", 0)

    # ---- the player level ----
    def level(self, p: Player) -> int:
        """Without saved profiles (tests, tools) everything is open."""
        return D.level_of(p.xp)[0] if self.profiles else D.MAX_LEVEL

    def gain(self, p: Player, xp: int) -> None:
        if not self.profiles:
            return
        old = self.level(p)
        p.xp += xp
        new = self.level(p)
        if new > old:
            opened = [u for lv in range(old + 1, new + 1) for u in D.unlocks_at(lv)]
            self.send(p, {"t": "levelup", "lv": new, "open": opened})
            if new >= 5:
                self.unlock_skin(p, "carbon")
            self.stat(p.uid, "pve_level", new, False)

    def unlock_skin(self, p: Player, k: str, quiet: bool = False) -> None:
        """A weapon skin opens for good."""
        if k in p.wskins:
            return
        p.wskins.add(k)
        if self.profiles:
            self.profiles.add(p.uid, 0, {"wskins": sorted(p.wskins)})
        if not quiet:
            self.send(p, {"t": "wskin", "k": k})

    def save(self, p: Player) -> None:
        if self.profiles and p.xp > p.xp_saved:
            self.profiles.add(p.uid, p.xp - p.xp_saved, {"kills": p.zkills})
            p.xp_saved = p.xp
        if p.zkills:
            self.stat(p.uid, "zkills", p.zkills, True)
            p.zkills = 0

    def offer_perk(self, p: Player) -> None:
        free = [k for k in D.PERKS if p.perks.get(k, 0) < D.PERK_MAX]
        p.perk_offer = random.sample(free, min(3, len(free))) if p.perk_picks > 0 and free else []
        if p.perk_offer:
            self.send(p, {"t": "perks", "list": p.perk_offer})

    def on_perk(self, p: Player, k: str) -> None:
        if k not in p.perk_offer:
            return
        p.perks[k] = p.perks.get(k, 0) + 1
        p.perk_picks -= 1
        if k == "maxhp":
            self.apply_class(p)
            p.hp = min(p.max_hp, p.hp + D.PERKS["maxhp"])
        self.offer_perk(p)

    def spawn(self, p: Player) -> None:
        super().spawn(p)
        p.down = False
        p.hp = getattr(p, "max_hp", 100)
        p.armor = max(p.armor, D.CLASSES[getattr(p, "cls", D.DEFAULT_CLASS)]["armor"])

    def pay(self, p: Player, amount: float) -> None:
        p.money = int(min(D.MAX_MONEY, p.money + amount))

    # ---- the loop ----
    def tick(self, now: float, dt: float) -> None:
        if self.phase in ("warmup", "starting"):
            self.start_run(now)
            return
        if self.phase == "prep" and now >= self.phase_end:
            self.start_wave(now)
        elif self.phase == "gameover" and now >= self.phase_end:
            self.start_run(now)
            return
        if self.phase == "wave":
            if self.queue and now >= self.spawn_at and len(self.zombies) < MAX_ALIVE:
                kind, elite = self.queue.pop(0) if isinstance(self.queue[0], tuple) else (self.queue.pop(0), False)
                if kind == "hunt":                                   # the hunted one: a big elite worth a bonus for everyone
                    zb = self.spawn_zombie(D.HUNT["kind"], True)
                    zb.hp = zb.max = int(zb.max * D.HUNT["hp"])
                    self.hunt_id = zb.id
                    self.fx.append(["hunt", zb.id])
                else:
                    self.spawn_zombie(kind, elite)
                self.spawn_at = now + max(0.25, 1.4 - self.wave * 0.06) * (D.HORDE["spawn"] if self.event in ("horde", "final") else 1)
            self.move_zombies(now, dt)
            self.turrets(now)
            for p in self.players.values():
                if p.down and now >= p.down_until:
                    self.die(p, None)
            if not self.queue and not self.zombies:
                self.end_wave(now)
            elif not any(standing(p) for p in self.players.values()):
                for p in self.players.values():
                    if p.down:
                        self.die(p, None)
                self.game_over(now)
        if self.phase in ("wave", "prep"):
            self.projectiles(now, dt)
            self.helicopter(now, dt)
            self.hazards(now, dt)
            if now >= self.supply_next and any(standing(q) for q in self.players.values()):
                self.drop_supply(now)
        self.grenades(now, dt)
        self.pick_up(now)
        for p in self.players.values():
            for k in [k for k, t in getattr(p, "boost", {}).items() if t <= now]:
                del p.boost[k]
            if p.reload_until and now >= p.reload_until:
                p.reload_until = 0.0
                self.finish_reload(p)
        for i in [i for i, it in self.pickups.items() if it["until"] <= now]:
            del self.pickups[i]

    def finish_reload(self, p: Player) -> None:
        name = p.weapons.get(p.slot)
        if not name or name not in p.ammo:
            return
        a, mag = p.ammo[name], self.mag_size(p, name)
        need = mag - a[0]
        if a[1] < 0:                                             # the endless pistol
            a[0] = mag
        else:
            take = min(need, a[1]); a[0] += take; a[1] -= take

    def mag_size(self, p: Player, name: str) -> int:
        return spec(p, name)["mag"]

    def start_run(self, now: float) -> None:
        self.wave, self.zombies, self.queue, self.pickups, self.projs, self.pools = 0, {}, [], {}, [], []
        self.builds, self.bcell = {}, {}
        self.event, self.heli, self.gen, self.hunt_id = "", None, None, 0
        self.place_props(now)
        self.heli_next = now + random.uniform(*D.HELI["every"])
        self.supply_next = now + random.uniform(*D.SUPPLY["every"])
        for p in self.players.values():
            p.money, p.boost, p.kills, p.deaths, p.hs_streak, p.hp_bonus, p.ab_cd = D.START_MONEY, {}, 0, 0, 0, 0, 0.0
            p.perks, p.perk_offer, p.perk_picks = {}, [], 0
            self.apply_class(p)
            self.kit(p)
            self.spawn(p)
        self.phase, self.phase_end = "prep", now + FIRST_PREP
        self.all({"t": "msg", "k": "pve_start"})

    def wave_mix(self, w: int, n_players: int) -> list[tuple[str, bool]]:
        """The enemies of a wave: walkers mostly, the other kinds from their first wave and more of them later."""
        count = 5 + w * 3 + (n_players - 1) * (2 + w // 2)
        weights = {"walker": 10}
        for kind, c in D.Z.items():
            if kind != "walker" and not c.get("boss") and w >= c["wave"]:
                weights[kind] = min(5, 1 + (w - c["wave"]) * 0.5) if kind not in ("brute", "screamer") else min(1.6, 0.6 + (w - c["wave"]) * 0.1)
        pool = [k for k, v in weights.items() for _ in range(int(v * 10))]
        e = D.ELITE
        elite_p = 0 if w < e["from_wave"] else min(e["max"], e["chance"] + e["per_wave"] * (w - e["from_wave"]))
        boss = self.boss_of(w)
        if boss:
            count = int(count * 0.6)
        mix = [(random.choice(pool), random.random() < elite_p) for _ in range(count)]
        if boss:
            mix.insert(len(mix) // 3, (boss, False))
        return mix

    @staticmethod
    def boss_of(w: int) -> str:
        return D.BOSSES[(w // D.BOSS_EVERY - 1) % len(D.BOSSES)] if w % D.BOSS_EVERY == 0 else ""

    def start_wave(self, now: float) -> None:
        self.wave += 1
        w, n_players = self.wave, max(1, len(self.players))
        self.queue, self.spawn_at = self.wave_mix(w, n_players), now + 1.0
        self.event = ""
        if w >= D.FINAL_WAVE:                                   # the last stand: a big horde and every boss
            self.event = "final"
            self.queue += [(random.choice([k for k, _ in self.queue if not D.Z[k].get("boss")] or ["walker"]), False) for _ in range(len(self.queue))]
            for i, b in enumerate(D.BOSSES):
                self.queue.insert((i + 1) * len(self.queue) // 4, (b, False))
        elif not self.boss_of(w) and w >= D.EVENT_FROM and random.random() < D.EVENT_CHANCE:
            self.event = random.choice(D.EVENTS)
        if self.event == "horde":
            self.queue += [random.choice(self.queue) for _ in range(int(len(self.queue) * (D.HORDE["count"] - 1)))]
        elif self.event == "generator" and not self.place_generator():
            self.event = ""
        elif self.event == "hunt":
            self.queue.insert(len(self.queue) // 2, ("hunt", True))
        if self.event:
            self.all({"t": "event", "k": self.event})
        self.fell_this_wave = False
        for p in self.players.values():
            p.hurt_wave = False
        self.phase, self.phase_end, self.round_start = "wave", now + 9999, now
        new = [k for k, c in D.Z.items() if c["wave"] == w and k != "walker" and not c.get("boss")]
        self.all({"t": "wave", "n": w, "count": len(self.queue), "boss": self.boss_of(w), "new": new})

    def end_wave(self, now: float) -> None:
        if self.event == "generator" and self.gen:                 # the generator held: a bonus for everyone
            g = D.GENERATOR["bonus"][0] + D.GENERATOR["bonus"][1] * self.wave
            for q in self.players.values():
                self.pay(q, g)
                self.send(q, {"t": "bonus", "k": "generator", "v": g})
        if self.gen:
            self.builds.pop(self.gen["id"], None); self.bcell.pop(self.gen["cell"], None)
            self.gen = None
        if self.wave >= D.FINAL_WAVE:
            return self.victory(now)
        self.event = ""
        bonus = D.WAVE_BONUS(self.wave)
        team = len(self.players) > 1 and not self.fell_this_wave
        for p in self.players.values():
            extra = []
            self.pay(p, bonus)
            if team:
                self.pay(p, D.TEAM_BONUS); extra.append("team")
            if not p.hurt_wave and p.alive:
                self.pay(p, D.FLAWLESS_BONUS); extra.append("flawless")
            if not p.alive:
                self.kit(p)
            self.spawn(p)                                      # the fallen come back, everyone is healed
            self.send(p, {"t": "wave_end", "n": self.wave, "bonus": bonus, "extra": extra})
            self.gain(p, D.XP["wave"] * self.wave)
            if self.wave % D.PERK_EVERY == 0:
                p.perk_picks += 1
                if not p.perk_offer:
                    self.offer_perk(p)
            self.save(p)
        if self.wave % D.AMMO_CRATE_EVERY == 0:                 # a crate of ammunition in the base for everyone
            x, z = random.choice(self.map.spawns["ct"])
            self.pickups[self.next_pick] = {"kind": "ammo_crate", "pos": [x + 1, self.map.ground(x + 1, z), z], "until": now + PREP + 30, "takers": set()}
            self.next_pick += 1
        self.phase, self.phase_end = "prep", now + PREP

    def victory(self, now: float) -> None:
        """Wave 30 is cleared: the run is won."""
        self.event = ""
        self.phase, self.phase_end = "gameover", now + OVER_WAIT * 2
        self.best = max(self.best, self.wave)
        for p in self.players.values():
            self.pay(p, D.FINAL_BONUS)
            self.record(p.uid, self.wave, True)
            self.stat(p.uid, "final", 1, True)
            self.unlock_skin(p, "void")
            self.gain(p, D.XP["boss"] * 5)
            self.save(p)
        self.all({"t": "victory", "wave": self.wave, "table": [{"n": p.nick, "k": p.kills, "d": p.deaths} for p in self.players.values()]})
        self.zombies, self.queue, self.heli = {}, [], None

    def game_over(self, now: float) -> None:
        self.phase, self.phase_end = "gameover", now + OVER_WAIT
        reached = max(0, self.wave - 1) + (0 if self.queue or self.zombies else 1)
        self.best = max(self.best, self.wave)
        for p in self.players.values():
            self.record(p.uid, self.wave, False)
            self.save(p)
        self.all({"t": "gameover", "wave": self.wave, "reached": reached,
                  "table": [{"n": p.nick, "k": p.kills, "d": p.deaths} for p in self.players.values()]})
        self.zombies, self.queue, self.heli, self.event = {}, [], None, ""

    # ---- map objects ----
    def place_props(self, now: float) -> None:
        """A new run: the map's barrels are whole again, doors are closed, stashes are full."""
        self.barrels = {p["id"]: [p["x"], self.map.ground(p["x"], p["z"]), p["z"]] for p in self.map.props if p["k"] == "barrel"}
        for p in self.map.props:
            if p["k"] == "door":
                c, r = int(p["x"]), int(p["z"])
                B = D.BUILDS["door"]
                b = {"id": self.next_b, "k": "door", "by": 0, "pos": [c + 0.5, self.map.ground(p["x"], p["z"]), r + 0.5], "cell": (r, c), "hp": float(B["hp"]),
                     "max": B["hp"], "yaw": 0.0, "ammo": 0, "next": 0.0, "aim": 0.0}
                self.next_b += 1
                self.builds[b["id"]] = self.bcell[b["cell"]] = b
            elif p["k"] == "stash":
                self.pickups[self.next_pick] = {"kind": "stash", "pos": [p["x"], self.map.ground(p["x"], p["z"]), p["z"]], "until": now + 10 ** 7, "takers": set()}
                self.next_pick += 1
        self.field_at = 0.0

    def barrel_hit(self, o, ray, far: float):
        """The nearest barrel on a ray before `far`: (t, id) or None."""
        best = None
        for bid, (x, y, z) in getattr(self, "barrels", {}).items():
            t = ray_box(o, ray, (x - 0.3, y, z - 0.3), (x + 0.3, y + 1.0, z + 0.3))
            if t is not None and t < far and (best is None or t < best[0]):
                best = (t, bid)
        return best

    def blow_barrel(self, bid: int, owner: Player | None) -> None:
        pos = self.barrels.pop(bid, None)
        if not pos:
            return
        B = D.BARREL
        at = [pos[0], pos[1] + 0.6, pos[2]]
        for q in self.players.values():
            dd = math.dist(q.pos, pos)
            if standing(q) and dd < B["radius"]:
                self.hurt_player(q, None, B["player_dmg"] * (1 - dd / B["radius"] * 0.6), src=pos)
        self.fx.append(["pg", bid])
        self.explode(at, B["radius"], B["dmg"], owner)

    def hazards(self, now: float, dt: float) -> None:
        """Toxic sludge and live rails hurt players; live rails burn zombies too."""
        for q in self.players.values():
            ch = self.map.zone(q.pos[0], q.pos[2])
            hz = D.HAZARD.get(ch)
            if hz and standing(q) and q.pos[1] < self.map.ground(q.pos[0], q.pos[2]) + 0.2:
                q.hz_acc = getattr(q, "hz_acc", 0.0) + hz["player"] * dt
                if q.hz_acc >= 4:
                    dmg, q.hz_acc = q.hz_acc, 0.0
                    self.hurt_player(q, None, dmg, src=q.pos)
                    if ch == "e":
                        self.fx.append(["sp", round(q.pos[0], 2), round(q.pos[1], 2), round(q.pos[2], 2)])
        for zb in list(self.zombies.values()):
            hz = D.HAZARD.get(self.map.zone(zb.pos[0], zb.pos[2]))
            if hz and hz.get("zombie"):
                zb.hz_acc = getattr(zb, "hz_acc", 0.0) + hz["zombie"] * dt
                if zb.hz_acc >= 8:
                    dmg, zb.hz_acc = zb.hz_acc, 0.0
                    zb.shock_until = now + 0.3
                    near = [q for q in self.players.values() if standing(q)]
                    if near:
                        self.hit_zombie(min(near, key=lambda q: math.dist(q.pos, zb.pos)), zb, dmg, False, raw=True)
                    self.fx.append(["sp", round(zb.pos[0], 2), round(zb.pos[1], 2), round(zb.pos[2], 2)])

    # ---- events ----
    def open_cells(self, around, r0: float, r1: float) -> list[tuple[float, float]]:
        """Free floor cells at a distance from a point (for a generator or a falling crate)."""
        m, out = self.map, []
        gy = m.ground(around[0], around[1])
        for r in range(m.h):
            for c in range(m.w):
                cx, cz = c + 0.5, r + 0.5
                if r0 <= math.hypot(cx - around[0], cz - around[1]) <= r1 and cell_h(m.rows[r][c]) < 9 and abs(m.ground(cx, cz) - gy) < 0.3 \
                        and (r, c) not in self.bcell:
                    out.append((cx, cz))
        return out

    def place_generator(self) -> bool:
        base = random.choice(self.map.spawns["ct"])
        cells = [c for c in self.open_cells(base, 3, 7) if all(math.hypot(c[0] - q.pos[0], c[1] - q.pos[2]) > 1 for q in self.players.values())]
        if not cells:
            return False
        cx, cz = random.choice(cells)
        G = D.GENERATOR
        b = {"id": self.next_b, "k": "generator", "by": 0, "pos": [cx, self.map.ground(cx, cz), cz], "cell": (int(cz), int(cx)), "hp": float(G["hp"]), "max": G["hp"],
             "yaw": 0.0, "ammo": 0, "next": 0.0, "aim": 0.0}
        self.next_b += 1
        self.builds[b["id"]] = self.bcell[b["cell"]] = self.gen = b
        self.field_at = 0.0
        return True

    def drop_supply(self, now: float) -> None:
        q = random.choice([q for q in self.players.values() if standing(q)])
        cells = self.open_cells((q.pos[0], q.pos[2]), 4, 10)
        self.supply_next = now + random.uniform(*D.SUPPLY["every"])
        if not cells:
            return
        x, z = random.choice(cells)
        self.projs.append({"k": "supply", "p": [x, self.map.ground(x, z) + D.SUPPLY["height"], z], "v": [0, -D.SUPPLY["fall"], 0], "g": 0, "by": "sky", "ttl": 30})
        self.all({"t": "event", "k": "supply"})

    def helicopter(self, now: float, dt: float) -> None:
        """Every 10-15 minutes a helicopter circles over the team for a while and shoots zombies with a minigun."""
        H = D.HELI
        team = [q for q in self.players.values() if standing(q)]
        if not self.heli:
            if now >= self.heli_next and team and self.phase == "wave":
                self.heli = {"until": now + H["time"], "next": now + 2.0, "a": random.uniform(0, 6.3), "pos": [0.0, 0.0, 0.0], "yaw": 0.0}
                self.heli_next = now + random.uniform(*H["every"])
                self.all({"t": "event", "k": "heli"})
            else:
                return
        h = self.heli
        if now >= h["until"] or not team:
            self.heli = None
            self.all({"t": "event", "k": "heli_end"})
            return
        cx = sum(q.pos[0] for q in team) / len(team)
        cz = sum(q.pos[2] for q in team) / len(team)
        h["a"] += dt * 0.35
        h["pos"] = [cx + math.cos(h["a"]) * 9, self.map.ground(cx, cz) + H["height"], cz + math.sin(h["a"]) * 9]
        h["yaw"] = math.atan2(-math.sin(h["a"]), -math.cos(h["a"])) + math.pi / 2
        if now < h["next"]:
            return
        h["next"] = now + H["rate"]
        near = [zb for zb in self.zombies.values() if math.hypot(zb.pos[0] - cx, zb.pos[2] - cz) < H["range"]]
        if not near:
            return
        zb = random.choice(near)
        o = h["pos"]
        tgt = (zb.pos[0], zb.pos[1] + 1.0 * zb.size, zb.pos[2])
        self.fx.append(["t", round(o[0], 2), round(o[1] - 0.6, 2), round(o[2], 2), round(tgt[0], 2), round(tgt[1], 2), round(tgt[2], 2)])
        self.hit_zombie(min(team, key=lambda q: math.hypot(q.pos[0] - zb.pos[0], q.pos[2] - zb.pos[2])), zb, H["dmg"], False, src="turret")

    # ---- zombies ----
    def spawn_zombie(self, kind: str, elite: bool = False, near=None) -> None:
        alive = [p for p in self.players.values() if p.alive]
        spots = self.map.zombie_spawns
        if alive:                                           # not right next to a player
            far = [s for s in spots if min(math.dist(s, (p.pos[0], p.pos[2])) for p in alive) > 9]
            spots = far or spots
        x, z = near if near else random.choice(spots)
        x += random.uniform(-0.6, 0.6) if near else random.uniform(-0.3, 0.3); z += random.uniform(-0.6, 0.6) if near else random.uniform(-0.3, 0.3)
        if self.map.ground(x, z) > 4:
            x, z = random.choice(spots)
        zb = Zombie(self.next_z, kind, (x, self.map.ground(x, z), z), self.wave, max(1, len(self.players)), elite)
        self.next_z += 1
        self.zombies[zb.id] = zb
        return zb

    def build_field(self) -> None:
        """Two fields: one going around buildings, one going through them (when a base is closed, zombies break in);
        with a generator to defend, a third one leading to it."""
        self.field2 = self.make_field(set())
        self.field = self.make_field({c for c, b in self.bcell.items() if b["k"] != "generator" and D.BUILDS[b["k"]]["block"]}) if self.bcell else self.field2
        self.gfield = self.make_field(set(), [self.gen["cell"]]) if self.gen else None

    def make_field(self, closed: set, seeds=None) -> list[list[int]]:
        """Steps from every cell to the nearest player on their feet (or to the given cells), walking only where a zombie can go."""
        m = self.map
        inf = 10 ** 6
        f = [[inf] * m.w for _ in range(m.h)]
        q = deque()
        hg = getattr(m, "hgrid", None)
        if hg is None:                                         # the heights of the cells, worked out once per map
            hg = m.hgrid = [[cell_h(ch) for ch in row] for row in m.rows]
        if seeds is None:
            seeds = [(int(p.pos[2]), int(p.pos[0])) for p in self.players.values() if standing(p)]
        for r, c in seeds:
            if 0 <= r < m.h and 0 <= c < m.w:
                f[r][c] = 0
                q.append((r, c))
        while q:
            r, c = q.popleft()
            h, nxt = hg[r][c], f[r][c] + 1
            for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                if not (0 <= nr < m.h and 0 <= nc < m.w) or f[nr][nc] <= nxt:
                    continue
                nh = hg[nr][nc]
                if nh == 9 or h - nh > 1 or (nr, nc) in closed:   # from the neighbour up to here must be a step a zombie can take
                    continue
                f[nr][nc] = nxt
                q.append((nr, nc))
        return f

    def walk(self, zb: Zombie, vx: float, vz: float, dt: float) -> dict | None:
        """Move with the map: a zombie steps up half a metre at most and falls down gently. A barricade or a turret
        stops it: the building is returned so the zombie can break it."""
        x, y, z = zb.pos
        m = self.map
        blocked = None
        here = (int(z), int(x))
        for ax in (0, 2):
            np_ = [x, y, z]
            np_[ax] += vx if ax == 0 else vz
            gh = m.ground(np_[0], np_[2])
            cell = (int(np_[2]), int(np_[0]))
            b = self.bcell.get(cell) if cell != here else None
            if b and D.BUILDS[b["k"]]["block"]:
                blocked = b
                continue
            if gh - y <= UNIT + 0.01:
                if ax == 0:
                    x = np_[0]
                else:
                    z = np_[2]
                y = max(gh, y - 9 * dt) if gh < y else gh
        zb.pos = [x, y, z]
        return blocked

    def los(self, a, b) -> bool:
        d = [b[i] - a[i] for i in range(3)]
        n = math.sqrt(sum(v * v for v in d)) or 1
        return self.map.wall_dist(a, [v / n for v in d], n) >= n - 0.3

    def move_zombies(self, now: float, dt: float) -> None:
        if now - self.field_at > 0.5 or self.field is None:
            self.field_at = now
            self.build_field()
        alive = [p for p in self.players.values() if standing(p)]
        if not alive:
            return
        m, f, f2 = self.map, self.field, self.field2 or self.field
        forts = [p for p in alive if p.boost.get("fort")]
        grid: dict[tuple[int, int], list] = {}                  # zombies by cell, for keeping apart
        for o in self.zombies.values():
            grid.setdefault((int(o.pos[0]), int(o.pos[2])), []).append(o)
        zs = list(self.zombies.values())
        for zb in zs:
            if zb.id not in self.zombies:
                continue
            c = zb.c
            boss = zb.boss
            if zb.burn_until > now:                                         # fire eats it a little every moment
                zb.burn_acc += zb.burn_dps * dt
                if zb.burn_acc >= 4:
                    dmg, zb.burn_acc = zb.burn_acc, 0.0
                    self.raw_damage(zb, dmg, zb.burn_by)
                    if zb.id not in self.zombies:
                        continue
            x, y, z = zb.pos
            target = min(alive, key=lambda p: (p.pos[0] - x) ** 2 + (p.pos[2] - z) ** 2)
            near_fort = [p for p in forts if math.hypot(p.pos[0] - x, p.pos[2] - z) < D.TAUNT_RANGE]
            taunted = False
            if near_fort:                                                  # a fortified tank draws them in
                target = near_fort[0]
                taunted = self.los((x, y + 1.2, z), (target.pos[0], target.pos[1] + 1.2, target.pos[2]))
            slow = 1.0
            trap = self.bcell.get((int(z), int(x)))
            if trap and trap["k"] == "trap":                               # spikes: hurt, slow, wear down
                T = D.BUILDS["trap"]
                slow = T["slow"]
                trap["acc"] = trap.get("acc", 0) + T["dps"] * dt
                trap["hp"] -= T["wear"] * dt * (2 if zb.boss else 1)
                if trap["acc"] >= 5:
                    dmg, trap["acc"] = trap["acc"], 0
                    self.raw_damage(zb, dmg, trap["by"])
                if trap["hp"] <= 0:
                    self.break_build(trap)
                if zb.id not in self.zombies:
                    continue
            tx, tz = target.pos[0] - x, target.pos[2] - z
            d = math.hypot(tx, tz)
            # pushes fade; a staggered zombie only slides
            if zb.vx or zb.vz:
                hit_b = self.walk(zb, zb.vx * dt, zb.vz * dt, dt)
                if hit_b and zb.state == "charge":
                    self.hurt_build(hit_b, zb.dmg * 3)
                    zb.state, zb.vx, zb.vz = "", 0.0, 0.0
                zb.vx *= 0.82; zb.vz *= 0.82
                if abs(zb.vx) + abs(zb.vz) < 0.2:
                    zb.vx = zb.vz = 0.0
            if zb.state and now >= zb.state_until:
                if zb.state == "fuse":
                    self.blow_up(zb, None)
                    continue
                zb.state = ""
            if zb.state in ("stagger", "dodge", "leap", "charge"):
                if zb.state == "charge" and d < 1.0 + 0.35 * zb.size:         # the charge hits hard and pushes
                    zb.state = ""
                    self.hurt_player(target, zb, zb.dmg * 1.5)
                    self.send(target, {"t": "push", "v": [tx / (d or 1) * 9, 3, tz / (d or 1) * 9]})
                continue
            # abilities
            if boss and self.boss_ai(zb, target, tx, tz, d, now, dt):
                continue
            if c.get("boom") and d < 1.6 and zb.state != "fuse":
                zb.state, zb.state_until = "fuse", now + 0.6
                self.fx.append(["f", zb.id])
                continue
            if not boss and c.get("charge") and 4 < d < 10 and now >= zb.cd:
                zb.state, zb.state_until, zb.cd = "charge", now + 1.1, now + c["charge"]
                zb.vx, zb.vz = tx / d * 8.5, tz / d * 8.5
                zb.yaw = math.atan2(tx, -tz)
                continue
            if c.get("leap") and 3 < d < 7 and now >= zb.cd:
                zb.state, zb.state_until, zb.cd = "leap", now + 0.4, now + c["leap"]
                zb.vx, zb.vz = tx / d * 9, tz / d * 9
                continue
            if not boss and c.get("summon") and d < 16 and now >= zb.cd and zb.summons < 3:
                zb.cd, zb.summons = now + 9, zb.summons + 1
                for _ in range(c["summon"]):
                    self.spawn_zombie("walker", False, near=(x, z))
                self.fx.append(["scream", round(x, 1), round(y, 1), round(z, 1)])
            spit = c.get("spit") and 6 < d < 15 and self.los((x, y + 1.4, z), (target.pos[0], target.pos[1] + 1.2, target.pos[2]))
            if spit and now >= zb.cd:
                zb.cd = now + c["rate"]
                t = d / 11
                self.projs.append({"k": "acid", "p": [x, y + 1.5, z], "v": [tx / t, 9.0 * 0.5 + (target.pos[1] - y) / t, tz / t], "by": "z", "dmg": zb.dmg, "ttl": 3})
                zb.yaw = math.atan2(tx, -tz)
                continue
            if spit or (c.get("spit") and d < 6):                          # a spitter keeps its distance
                if d < 6:
                    self.walk(zb, -tx / d * zb.speed * dt, -tz / d * zb.speed * dt, dt)
                zb.yaw = math.atan2(tx, -tz)
                continue
            reach = 0.9 + (0.45 if boss else 0.3) * zb.size
            if d < reach and abs(target.pos[1] - y) < 1.4:
                zb.yaw = math.atan2(tx, -tz)
                if now - zb.last_hit >= zb.rate:
                    zb.last_hit = now
                    self.hurt_player(target, zb)
                continue
            # direction: straight at the player when close and in the open, otherwise down the distance field
            cc, r = int(x), int(z)
            gx, gz = tx, tz
            to_gen = self.gen and self.gfield and zb.id % 2 == 0 and not zb.boss and d > 3
            if to_gen:                                                     # half of them go for the generator
                gx, gz = self.gen["pos"][0] - x, self.gen["pos"][2] - z
            if (d > 2.5 or to_gen) and not taunted and 0 <= r < m.h and 0 <= cc < m.w:
                ff = self.gfield if to_gen else f if f[r][cc] < 10 ** 6 else f2   # no way around the buildings: through them
                best, bv = None, ff[r][cc]
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nr, nc = r + dr, cc + dc
                    if 0 <= nr < m.h and 0 <= nc < m.w and ff[nr][nc] < bv:
                        if dr and dc and (ff[r + dr][cc] >= 10 ** 6 or ff[r][cc + dc] >= 10 ** 6):
                            continue                       # no cutting corners through walls
                        best, bv = (nc + 0.5, nr + 0.5), ff[nr][nc]
                if best:
                    gx, gz = best[0] - x, best[1] - z
            n = math.hypot(gx, gz) or 1
            sx = sz = 0.0                                     # keep a little apart from each other (neighbouring cells only)
            for gc in ((cc + i, r + j) for i in (-1, 0, 1) for j in (-1, 0, 1)):
                for o in grid.get(gc, ()):
                    if o is not zb:
                        ox, oz = x - o.pos[0], z - o.pos[2]
                        dd = ox * ox + oz * oz
                        if 0 < dd < 0.5:
                            sx += ox / dd * 0.08; sz += oz / dd * 0.08
            step = zb.speed * dt * slow * (D.BLACKOUT_SPEED if self.event == "blackout" else 1)
            blocked = self.walk(zb, gx / n * step + sx * dt * 10, gz / n * step + sz * dt * 10, dt)
            zb.yaw = math.atan2(gx, -gz)
            if blocked and now - zb.last_hit >= zb.rate:                   # a building in the way: break it
                zb.last_hit = now
                self.hurt_build(blocked, zb.dmg * (2.5 if zb.boss else 1.5))
        for pl in self.pools:                                 # acid burns whoever stands in it
            for q in alive:
                if math.hypot(q.pos[0] - pl["p"][0], q.pos[2] - pl["p"][2]) < pl["r"] and abs(q.pos[1] - pl["p"][1]) < 1:
                    pl["acc"] = pl.get("acc", {})
                    pl["acc"][q.id] = pl["acc"].get(q.id, 0) + D.ACID_POOL["dps"] * dt
                    if pl["acc"][q.id] >= 1:
                        dmg = int(pl["acc"][q.id]); pl["acc"][q.id] -= dmg
                        self.hurt_player(q, None, dmg, src=pl["p"])
        self.pools = [pl for pl in self.pools if pl["until"] > now]

    # ---- bosses ----
    def boss_ai(self, zb: Zombie, target: Player, tx: float, tz: float, d: float, now: float, dt: float) -> bool:
        """A boss's attacks by phase. True when it did something this moment (then it does not walk)."""
        c, ph, cd, k = zb.c, zb.phase, zb.cds, zb.kind
        x, y, z = zb.pos
        eye = (x, y + 1.6 * zb.size, z)
        see = lambda: self.los(eye, (target.pos[0], target.pos[1] + 1.2, target.pos[2]))  # noqa: E731

        def face():
            zb.yaw = math.atan2(tx, -tz)

        def charge(speed):
            zb.state, zb.state_until, cd["charge"] = "charge", now + 1.2, now + c["charge"]
            zb.vx, zb.vz = tx / d * speed, tz / d * speed
            face()
            self.fx.append(["roar", zb.id])
        if k == "butcher":
            if ph >= 2 and d < c["slam"]["r"] * 0.8 and now >= cd.get("slam", 0):
                cd["slam"] = now + c["slam"]["cd"]
                self.slam(zb, c["slam"])
                return True
            if ph >= 1 and 4 < d < 12 and now >= cd.get("charge", 0):
                charge(10.0)
                return True
            if 4 < d < 18 and now >= cd.get("cleaver", 0) and see():
                cd["cleaver"] = now + c["cleaver"]["cd"] * (0.7 if ph else 1)
                self.throw(zb, target, "cleaver", c["cleaver"]["dmg"], 15)
                face()
                return True
        elif k == "queen":
            if ph >= 1 and now >= cd.get("summon", 0):
                cd["summon"] = now + c["summon"]["cd"]
                for _ in range(c["summon"]["n"]):
                    self.spawn_zombie(random.choice(("spitter", "crawler", "runner")), False, near=(x, z))
                self.fx.append(["scream", round(x, 1), round(y, 1), round(z, 1)])
            if ph >= 2 and now >= cd.get("rain", 0):
                cd["rain"] = now + c["rain"]["cd"]
                alive = [q for q in self.players.values() if q.alive]
                for i in range(c["rain"]["n"]):
                    q = alive[i % len(alive)]
                    self.projs.append({"k": "acid", "p": [q.pos[0] + random.uniform(-3, 3), q.pos[1] + 11, q.pos[2] + random.uniform(-3, 3)],
                                       "v": [0, -3, 0], "by": "z", "dmg": 12, "ttl": 4})
            if d < 22 and now >= cd.get("volley", 0) and see():
                cd["volley"] = now + c["volley"]["cd"] * (0.75 if ph >= 2 else 1)
                n = c["volley"]["n"] + ph
                for i in range(n):
                    a = (i - (n - 1) / 2) * 0.2
                    rx, rz = tx * math.cos(a) - tz * math.sin(a), tx * math.sin(a) + tz * math.cos(a)
                    t = d / 12
                    self.projs.append({"k": "acid", "p": [x, y + 1.7 * zb.size, z], "v": [rx / t, 4.5 + (target.pos[1] - y - 1.5) / t, rz / t], "by": "z", "dmg": zb.dmg * 0.5, "ttl": 3})
                face()
                return True
            if d < 8:                                           # keeps its distance
                self.walk(zb, -tx / d * zb.speed * dt, -tz / d * zb.speed * dt, dt)
                face()
                return True
            if d < 14 and see():
                face()
                return True
        elif k == "colossus":
            if d < c["slam"]["r"] * 0.75 and now >= cd.get("slam", 0):
                cd["slam"] = now + c["slam"]["cd"] * (0.7 if ph >= 2 else 1)
                self.slam(zb, c["slam"])
                return True
            if ph >= 2 and 5 < d < 14 and now >= cd.get("charge", 0):
                charge(9.0)
                return True
            if ph >= 1 and 6 < d < 26 and now >= cd.get("rock", 0) and see():
                cd["rock"] = now + c["rock"]["cd"]
                self.throw(zb, target, "rock", c["rock"]["dmg"], 13)
                face()
                return True
        return False

    def throw(self, zb: Zombie, target: Player, kind: str, dmg: float, speed: float) -> None:
        """A boss throws something in an arc at a player (a cleaver, a rock)."""
        x, y, z = zb.pos
        o = [x, y + 1.7 * zb.size, z]
        dx, dz = target.pos[0] - o[0], target.pos[2] - o[2]
        dh = math.hypot(dx, dz) or 1
        t = dh / speed
        vy = (target.pos[1] + 1.0 - o[1]) / t + 0.5 * 9 * t
        self.projs.append({"k": kind, "p": o, "v": [dx / t, vy, dz / t], "by": "z", "dmg": dmg, "ttl": t + 1.5})

    def slam(self, zb: Zombie, a: dict) -> None:
        """A blow into the ground: hurts and throws back everyone near."""
        x, y, z = zb.pos
        for q in self.players.values():
            dd = math.hypot(q.pos[0] - x, q.pos[2] - z)
            if q.alive and dd < a["r"] and abs(q.pos[1] - y) < 2:
                self.hurt_player(q, zb, a["dmg"] * (1 - dd / a["r"] * 0.5))
                n = dd or 1
                self.send(q, {"t": "push", "v": [(q.pos[0] - x) / n * 8, 4, (q.pos[2] - z) / n * 8]})
        for b in list(self.builds.values()):
            if math.hypot(b["pos"][0] - x, b["pos"][2] - z) < a["r"]:
                self.hurt_build(b, a["dmg"] * 3)
        self.fx.append(["slam", round(x, 2), round(y, 2), round(z, 2), a["r"]])

    def boss_phase(self, zb: Zombie) -> None:
        """A boss gets angrier: faster; the colossus loses its plates in the last phase."""
        if zb.kind == "butcher" and zb.phase == 1:
            zb.speed *= 1.35
        elif zb.kind == "queen":
            zb.speed *= 1.15
        elif zb.kind == "colossus" and zb.phase == 2:
            zb.front, zb.speed = 0, zb.speed * 1.5
        self.fx.append(["ph", zb.id])
        self.all({"t": "boss_phase", "k": zb.kind, "ph": zb.phase + 1})

    def projectiles(self, now: float, dt: float) -> None:
        """Flying things: acid (a pool where it lands), a cleaver, a rock (bursts), grenades and plasma of players."""
        for pr in list(self.projs):
            speed = math.sqrt(sum(v * v for v in pr["v"]))
            steps = max(1, math.ceil(speed * dt / 0.3))          # small steps: a fast shot never jumps over a target
            h = dt / steps
            victim, hit_ground = None, False
            for _ in range(steps):
                pr["v"][1] -= pr.get("g", 9) * h
                pr["p"] = [pr["p"][i] + pr["v"][i] * h for i in range(3)]
                pr["ttl"] -= h
                gx, gy, gz = pr["p"]
                hit_ground = gy <= self.map.ground(gx, gz) + 0.05 or pr["ttl"] <= 0
                if pr["by"] == "sky":
                    victim = None
                elif pr["by"] == "z":
                    victim = next((q for q in self.players.values() if q.alive and math.hypot(q.pos[0] - gx, q.pos[2] - gz) < 0.6 and q.pos[1] - 0.2 < gy < q.pos[1] + 1.9), None)
                else:
                    victim = next((zb for zb in self.zombies.values() if math.hypot(zb.pos[0] - gx, zb.pos[2] - gz) < 0.35 * zb.size + 0.25
                                   and zb.pos[1] - 0.1 < gy < zb.pos[1] + 1.85 * zb.size), None)
                if victim or hit_ground:
                    break
            if not (victim or hit_ground):
                continue
            gx, gy, gz = pr["p"]
            self.projs.remove(pr)
            k = pr["k"]
            if k == "supply":
                y0 = self.map.ground(gx, gz)
                self.pickups[self.next_pick] = {"kind": "supply", "pos": [gx, y0, gz], "until": now + 120, "takers": set()}
                self.next_pick += 1
                self.fx.append(["x", round(gx, 2), round(y0, 2), round(gz, 2), 1.5, "rock"])
                continue
            if k == "acid":
                if victim:
                    self.hurt_player(victim, None, pr["dmg"], src=pr["p"])
                y0 = self.map.ground(gx, gz)
                self.pools.append({"p": [gx, y0, gz], "r": D.ACID_POOL["radius"], "until": now + D.ACID_POOL["time"]})
                self.fx.append(["a", round(gx, 2), round(y0 + 0.1, 2), round(gz, 2)])
            elif k == "cleaver":
                if victim:
                    self.hurt_player(victim, None, pr["dmg"], src=pr["p"])
                self.fx.append(["s", round(gx, 2), round(gy, 2), round(gz, 2), 1, 0])
            elif k == "rock":
                r = 2.5
                for q in self.players.values():
                    dd = math.dist(q.pos, pr["p"])
                    if q.alive and dd < r + 0.5:
                        self.hurt_player(q, None, pr["dmg"] * (1 - dd / (r + 0.5) * 0.5), src=pr["p"])
                self.fx.append(["x", round(gx, 2), round(gy, 2), round(gz, 2), r, "rock"])
                self.all({"t": "boom", "p": [round(gx, 2), round(gy, 2), round(gz, 2)], "small": 1})
            else:                                                    # a player's grenade or plasma ball
                self.explode(pr["p"], pr["r"], pr["dmg"], self.players.get(pr["by"]), k)

    def raw_damage(self, zb: Zombie, dmg: float, by: int) -> None:
        """Damage without a shot (fire): no dodging, no armour; the one who set the fire gets the kill."""
        owner = self.players.get(by)
        if owner:
            self.hit_zombie(owner, zb, dmg, False, raw=True)
            return
        zb.hp -= int(dmg)
        if zb.hp <= 0:
            self.zombies.pop(zb.id, None)
            self.fx.append(["d", zb.id, zb.kind, "fire", round(zb.pos[0], 2), round(zb.pos[1], 2), round(zb.pos[2], 2), round(zb.yaw, 2), int(zb.elite)])

    def blow_up(self, zb: Zombie, killer: Player | None) -> None:
        """An exploder bursts: hurts players near it and the zombies around it too."""
        self.zombies.pop(zb.id, None)
        r = zb.c["boom"]
        for q in self.players.values():
            dd = math.dist(q.pos, zb.pos)
            if q.alive and dd < r:
                self.hurt_player(q, zb, zb.dmg * (1 - dd / r * 0.6))
        for o in list(self.zombies.values()):
            dd = math.dist(o.pos, zb.pos)
            if dd < r and killer:
                self.hit_zombie(killer, o, 140 * (1 - dd / r * 0.6), False, src="boom")
            elif dd < r:
                o.hp -= int(80 * (1 - dd / r * 0.6))
                if o.hp <= 0:
                    self.zombies.pop(o.id, None)
                    self.fx.append(["d", o.id, o.kind, "boom"])
        for b in list(self.builds.values()):
            dd = math.dist(b["pos"], zb.pos)
            if dd < r:
                self.hurt_build(b, zb.dmg * 2 * (1 - dd / r * 0.5))
        self.fx.append(["x", round(zb.pos[0], 2), round(zb.pos[1] + 0.8, 2), round(zb.pos[2], 2), r])
        self.all({"t": "boom", "p": [round(v, 2) for v in zb.pos], "small": 1})

    def hurt_player(self, p: Player, zb: Zombie | None, dmg: float | None = None, src=None) -> None:
        if not standing(p):
            return
        dmg = zb.dmg if dmg is None else dmg
        if p.boost.get("fort"):
            dmg *= D.FORTIFY_TAKE
        src = src or (zb.pos if zb else p.pos)
        if p.armor > 0:
            absorbed = min(p.armor, dmg * 0.5)
            p.armor -= int(absorbed); dmg -= absorbed
        p.hp -= int(round(dmg))
        p.hurt_wave = True
        self.send(p, {"t": "hurt", "d": int(dmg), "from": [src[0], src[2]]})
        if p.hp <= 0:
            self.fell_this_wave = True
            if any(standing(q) for q in self.players.values() if q is not p):   # others can lift them
                p.hp, p.down, p.down_until, p.reload_until = 1, True, time.monotonic() + D.DOWN_TIME, 0.0
                self.all({"t": "downed", "n": p.nick, "id": p.id})
            else:
                self.die(p, zb)

    def die(self, p: Player, zb: Zombie | None) -> None:
        for slot in (1, 5, 2, 3):
            if p.weapons.get(slot) and p.weapons[slot] != D.STARTERS.get(slot):
                a = slot * 1.3
                self.drop_weapon(p, slot, at=[p.pos[0] + math.cos(a) * 0.5, p.pos[1], p.pos[2] + math.sin(a) * 0.5])
        p.hp, p.alive, p.down, p.dead_at = 0, False, False, time.monotonic()
        p.deaths += 1
        self.all({"t": "kill", "by": "", "bt": "z", "to": p.nick, "tt": "ct", "w": "z_" + (zb.kind if zb else "acid"), "hs": 0})

    def lift(self, q: Player, share: float, by: Player | None = None) -> None:
        q.down, q.hp = False, max(1, int(q.max_hp * share))
        self.all({"t": "lifted", "n": q.nick, "by": by.nick if by else ""})
        if by and by is not q:
            self.pay(by, D.TEAM_BONUS)
            self.stat(by.uid, "revives", 1, True)
            self.send(by, {"t": "bonus", "k": "revive", "v": D.TEAM_BONUS})

    # ---- abilities, lifting, repairing ----
    def on_ability(self, p: Player, now: float) -> None:
        if not standing(p) or now < p.ab_cd or self.phase == "gameover":
            return
        c = D.CLASSES[p.cls]
        p.ab_cd = now + c["cd"]
        ab = c["ability"]
        if ab == "adrenaline":
            p.boost["adren"] = now + c["time"]
        elif ab == "fortify":
            p.boost["fort"] = now + c["time"]
        elif ab == "heal":
            for q in self.players.values():
                if q.alive and math.dist(q.pos, p.pos) < D.HEAL["range"]:
                    if q.down:
                        self.lift(q, D.HEAL["lift"], p)
                    else:
                        q.hp = min(q.max_hp, q.hp + D.HEAL["hp"])
        elif ab == "overdrive":
            p.boost["over"] = now + c["time"]
            for b in self.builds.values():
                if b["by"] == p.id:
                    b["hp"] = min(b["max"], b["hp"] + b["max"] * 0.5)
                    if b["k"] == "turret":
                        b["ammo"] = D.BUILDS["turret"]["ammo"]
        self.fx.append(["ab", p.id, ab, round(p.pos[0], 2), round(p.pos[1], 2), round(p.pos[2], 2)])

    def on_use(self, p: Player, now: float) -> None:
        """E held: lift a fallen friend near you, or else repair the nearest building."""
        if not standing(p):
            return
        down = [q for q in self.players.values() if q.down and q is not p and math.dist(q.pos, p.pos) < D.REVIVE_RANGE]
        r = p.rev
        if down:
            q = min(down, key=lambda q: math.dist(q.pos, p.pos))
            if r["t"] == q.id and now - r["last"] < 0.5:
                r["prog"] += now - r["last"]
            else:
                r["prog"] = 0.0
            r["t"], r["last"] = q.id, now
            if r["prog"] >= D.REVIVE_TIME * (0.5 if p.cls == "medic" else 1):
                r["t"], r["prog"] = 0, 0.0
                self.lift(q, D.REVIVE_HP, p)
            return
        r["t"], r["prog"] = 0, 0.0
        T = D.BUILDS["turret"]
        near = [b for b in self.builds.values() if math.hypot(b["pos"][0] - p.pos[0], b["pos"][2] - p.pos[2]) < D.REPAIR["range"] + 0.5
                and (b["hp"] < b["max"] or (b["k"] == "turret" and b["ammo"] < T["ammo"]))]
        if not near:
            return
        b = min(near, key=lambda b: math.dist(b["pos"], p.pos))
        k = min(0.5, now - p.rep_last) if now - p.rep_last < 0.5 else 0.25
        p.rep_last = now
        k *= D.ENGINEER_REPAIR if p.cls == "engineer" else 1
        b["hp"] = min(b["max"], b["hp"] + D.REPAIR["hp"] * k)
        if b["k"] == "turret":
            b["ammo"] = min(T["ammo"], b["ammo"] + int(D.REPAIR["ammo"] * k))

    # ---- buildings ----
    def build_price(self, p: Player, kind: str) -> int:
        return int(D.BUILDS[kind]["price"] * (D.ENGINEER_COST if p.cls == "engineer" else 1))

    def build_limit(self, p: Player, kind: str) -> int:
        return D.BUILDS[kind]["limit"] + (D.ENGINEER_TURRETS if kind == "turret" and p.cls == "engineer" else 0)

    def on_build(self, p: Player, m: dict, now: float) -> None:
        kind = str(m.get("k") or "")
        B = D.BUILDS.get(kind)
        if not B or not standing(p) or self.phase == "gameover":
            return
        try:
            x, z = float(m["p"][0]), float(m["p"][1])
            yaw = float(m.get("yaw") or 0)
        except (KeyError, TypeError, ValueError, IndexError):
            return
        c, r = int(x), int(z)
        cx, cz = c + 0.5, r + 0.5
        mp = self.map
        why = ""
        if not (0 <= r < mp.h and 0 <= c < mp.w) or math.hypot(cx - p.pos[0], cz - p.pos[2]) > 4.5:
            why = "far"
        elif cell_h(mp.rows[r][c]) >= 9 or abs(mp.ground(cx, cz) - p.pos[1]) > 0.6 or (r, c) in self.bcell:
            why = "place"
        elif B["block"] and any(math.hypot(q.pos[0] - cx, q.pos[2] - cz) < 0.75 for q in self.players.values() if q.alive):
            why = "place"
        elif B["block"] and any(math.hypot(zx - cx, zz - cz) < 1.5 for zx, zz in mp.zombie_spawns):
            why = "place"
        elif sum(1 for b in self.builds.values() if b["by"] == p.id and b["k"] == kind) >= self.build_limit(p, kind):
            why = "limit"
        elif p.money < self.build_price(p, kind):
            why = "money"
        if why:
            return self.send(p, {"t": "msg", "k": "no_build_" + why})
        p.money -= self.build_price(p, kind)
        b = {"id": self.next_b, "k": kind, "by": p.id, "pos": [cx, mp.ground(cx, cz), cz], "cell": (r, c), "hp": float(B["hp"]), "max": B["hp"],
             "yaw": round(yaw / (math.pi / 2)) * (math.pi / 2), "ammo": B.get("ammo", 0), "next": 0.0, "aim": yaw}
        self.next_b += 1
        self.builds[b["id"]] = b
        self.bcell[b["cell"]] = b
        self.field_at = 0.0                                          # zombies re-think their way at once
        self.fx.append(["bd", b["id"]])

    def hurt_build(self, b: dict, dmg: float) -> None:
        b["hp"] -= dmg
        if b["hp"] <= 0:
            self.break_build(b)

    def break_build(self, b: dict) -> None:
        if self.builds.pop(b["id"], None):
            self.bcell.pop(b["cell"], None)
            self.field_at = 0.0
            if b["k"] == "generator":                                  # the lights go out
                self.gen = None
                self.event = "blackout"
                self.all({"t": "event", "k": "gen_lost"})
            self.fx.append(["bx", b["k"], round(b["pos"][0], 2), round(b["pos"][1], 2), round(b["pos"][2], 2)])

    def turrets(self, now: float) -> None:
        """Turrets shoot the nearest zombie they can see; the owner gets the money for kills."""
        T = D.BUILDS["turret"]
        for b in list(self.builds.values()):
            if b["k"] != "turret" or b["ammo"] <= 0 or now < b["next"]:
                continue
            o = (b["pos"][0], b["pos"][1] + 0.95, b["pos"][2])
            best, bd = None, T["range"]
            for zb in self.zombies.values():
                dd = math.dist(o, zb.pos)
                if dd < bd and self.los(o, (zb.pos[0], zb.pos[1] + 1.0 * zb.size, zb.pos[2])):
                    best, bd = zb, dd
            if not best:
                b["next"] = now + 0.25
                continue
            owner = self.players.get(b["by"])
            b["next"] = now + T["rate"] * (0.5 if owner and owner.boost.get("over") else 1) / (1 + D.PERKS["turret"] * (owner.perks.get("turret", 0) if owner else 0))
            b["ammo"] -= 1
            b["aim"] = math.atan2(best.pos[0] - o[0], -(best.pos[2] - o[2]))
            tgt = (best.pos[0], best.pos[1] + 1.0 * best.size, best.pos[2])
            self.fx.append(["t", round(o[0], 2), round(o[1], 2), round(o[2], 2), round(tgt[0], 2), round(tgt[1], 2), round(tgt[2], 2)])
            dmg = T["dmg"] * (1 + D.PERKS["turret"] * owner.perks.get("turret", 0) if owner else 1)
            if owner:
                self.hit_zombie(owner, best, dmg, False, src="turret")
            else:
                self.raw_damage(best, dmg, b["by"])

    def hit_zombie(self, p: Player, zb: Zombie, dmg: float, head: bool, knock: float = 0, pierce_armor: float = 0,
                   part: str | None = None, raw: bool = False, src: str = "gun") -> bool:
        if zb.id not in self.zombies:
            return False
        now = time.monotonic()
        crit = False
        if src == "gun" and not raw:                              # the weapon in hand: crits, lightning, fire rounds
            name = p.weapons.get(p.slot)
            w = spec(p, name) if name in D.W else {}
            if w.get("crit") and random.random() < w["crit"]:
                dmg, crit = dmg * 2, True
            if w.get("shock") and random.random() < w["shock"]:
                self.shock_proc(p, zb, dmg)
            if w.get("fire"):
                self.ignite(p, zb, D.MOD_FIRE)
        if raw:                                                   # fire: straight to health
            zb.hp -= int(dmg)
            zb.hurt_by[p.id] = now
            if zb.hp <= 0:
                self.kill_zombie(p, zb, False, "fire")
            elif zb.boss:
                self.check_phase(zb)
            return True
        if zb.state == "dodge" and random.random() < 0.6:          # caught mid-dodge: most shots miss
            return False
        if zb.c.get("dodge") and now >= zb.dodge_cd and zb.state == "" and random.random() < 0.45:
            ax, az = zb.pos[0] - p.pos[0], zb.pos[2] - p.pos[2]
            n = math.hypot(ax, az) or 1
            side = random.choice((-1, 1))
            zb.vx, zb.vz = -az / n * 7 * side, ax / n * 7 * side       # a quick step aside, then a cool-down
            zb.state, zb.state_until, zb.dodge_cd = "dodge", now + 0.35, now + zb.c["dodge"]
            self.fx.append(["dg", zb.id])
            return False
        if getattr(p, "boost", {}).get("damage"):
            dmg *= 2
        front = zb.front
        shielded = False
        weak = part == "weak"
        if weak:                                                  # a boss's weak zone: more damage, no armour
            dmg *= zb.c["weak_x"]
            pierce_armor = 1
        elif front and not head:                                  # an armoured zombie: the plates face forward
            ang = math.atan2(p.pos[0] - zb.pos[0], -(p.pos[2] - zb.pos[2])) - zb.yaw
            ang = (ang + math.pi) % (2 * math.pi) - math.pi
            if abs(ang) < 1.2:
                dmg *= 1 - front * (1 - pierce_armor)
                shielded = True
        dmg = dmg * (1 - zb.armor * (1 - pierce_armor)) * (2.0 if head else 1.0)
        zb.hp -= int(dmg)
        zb.hurt_by[p.id] = now
        cx, cy, cz = zb.pos[0], zb.pos[1] + (0.4 if zb.c.get("low") else (1.6 if head else 1.0)) * zb.size, zb.pos[2]
        self.fx.append(["w" if weak else "s" if shielded else "b", round(cx, 2), round(cy, 2), round(cz, 2), 1 if dmg < 40 else 2, zb.id])
        if (knock or dmg >= 70) and not zb.boss:                 # heavy hits stagger and push
            ax, az = zb.pos[0] - p.pos[0], zb.pos[2] - p.pos[2]
            n = math.hypot(ax, az) or 1
            push = knock or min(5, dmg / 30)
            zb.vx, zb.vz = ax / n * push, az / n * push
            if zb.state not in ("charge", "fuse"):
                zb.state, zb.state_until = "stagger", now + 0.18 + min(0.3, dmg / 400)
        self.send(p, {"t": "hit", "hs": int(head), "k": int(zb.hp <= 0), "a": int(shielded), "wk": int(weak), "cr": int(crit)})
        if zb.hp <= 0:
            self.kill_zombie(p, zb, head)
        elif zb.boss:
            self.check_phase(zb)
        return True

    def shock_proc(self, p: Player, zb: Zombie, dmg: float) -> None:
        """Lightning from a hit: jumps to the nearest enemies around."""
        a = D.SHOCK_PROC
        near = sorted((z2 for z2 in self.zombies.values() if z2.id != zb.id and math.dist(z2.pos, zb.pos) < a["jump"]),
                      key=lambda z2: math.dist(z2.pos, zb.pos))[: a["n"]]
        if not near:
            return
        pts = [round(zb.pos[0], 2), round(zb.pos[1] + 1.1 * zb.size, 2), round(zb.pos[2], 2)]
        for z2 in near:
            pts += [round(z2.pos[0], 2), round(z2.pos[1] + 1.1 * z2.size, 2), round(z2.pos[2], 2)]
            z2.shock_until = time.monotonic() + 0.3
        self.fx.append(["e"] + pts)
        for z2 in near:
            self.hit_zombie(p, z2, dmg * a["share"], False, src="proc")

    def check_phase(self, zb: Zombie) -> None:
        ph = sum(1 for t in zb.c["phases"] if zb.hp / zb.max <= t)
        if ph > zb.phase:
            zb.phase = ph
            self.boss_phase(zb)

    def kill_zombie(self, p: Player, zb: Zombie, head: bool, cause: str = "") -> None:
        if zb.id not in self.zombies:
            return
        if zb.c.get("boom"):                                     # an exploder takes its neighbours along
            self.blow_up(zb, p)
        self.zombies.pop(zb.id, None)
        self.fx.append(["d", zb.id, zb.kind, "head" if head else cause, round(zb.pos[0], 2), round(zb.pos[1], 2), round(zb.pos[2], 2), round(zb.yaw, 2), int(zb.elite)])
        p.kills += 1
        p.zkills += 1
        p.kills_total += 1
        if p.kills_total >= 1000:
            self.unlock_skin(p, "glitch")
        self.gain(p, D.XP["elite"] if zb.elite else D.XP["kill"])
        if p.perks.get("leech") and standing(p):
            p.hp = min(p.max_hp, p.hp + D.PERKS["leech"] * p.perks["leech"])
        reward = (zb.money + self.wave * 5) * (D.HORDE["money"] if self.event == "horde" else 1)
        if zb.id == self.hunt_id:
            self.hunt_id = 0
            hb = D.HUNT["bonus"][0] + D.HUNT["bonus"][1] * self.wave
            for q in self.players.values():
                self.pay(q, hb)
                self.send(q, {"t": "bonus", "k": "hunt", "v": hb})
        self.pay(p, reward)
        now = time.monotonic()
        for pid, t in zb.hurt_by.items():                      # a share for everyone who helped
            q = self.players.get(pid)
            if q and q is not p and now - t < 6:
                self.pay(q, reward * D.ASSIST_SHARE)
        if head:
            p.hs_streak += 1
            if p.hs_streak >= D.HEADSHOT_STREAK[0]:
                p.hs_streak = 0
                self.pay(p, D.HEADSHOT_STREAK[1])
                self.send(p, {"t": "bonus", "k": "headshots", "v": D.HEADSHOT_STREAK[1]})
        else:
            p.hs_streak = 0
        self.all({"t": "zdead", "id": zb.id})
        chance = 1.0 if zb.elite or zb.boss or zb.kind in ("brute", "screamer") else 0.2 if zb.kind == "walker" else 0.35
        if zb.elite:
            self.send(p, {"t": "bonus", "k": "elite", "v": int(reward)})
        if zb.boss:
            self.boss_down(zb)
        if random.random() < chance:
            self.drop(zb.pos, boss=zb.boss)

    def boss_down(self, zb: Zombie) -> None:
        """A boss fell: money for everyone and its rewards, one of each for every player."""
        bonus = D.BOSS_BONUS(self.wave)
        for q in self.players.values():
            self.pay(q, bonus)
            self.gain(q, D.XP["boss"])
            self.stat(q.uid, "bosses", 1, True)
            self.stat(q.uid, "boss_" + zb.kind, 1, True)
            self.unlock_skin(q, {"butcher": "blood", "queen": "toxic", "colossus": "gold"}[zb.kind])
        for i, kind in enumerate(D.BOSS_REWARD[zb.kind]):
            a = i * 2.1
            self.pickups[self.next_pick] = {"kind": kind, "pos": [zb.pos[0] + math.cos(a) * 1.2, zb.pos[1], zb.pos[2] + math.sin(a) * 1.2],
                                            "until": time.monotonic() + 90, "takers": set()}
            self.next_pick += 1
        self.all({"t": "boss_down", "k": zb.kind, "bonus": bonus})

    def drop(self, pos, boss: bool = False) -> None:
        kinds = [k for k, w in DROPS for _ in range(w)]
        for _ in range(3 if boss else 1):
            kind = "maxhp" if boss and not self.pickups else random.choice(kinds)
            self.pickups[self.next_pick] = {"kind": kind, "pos": [pos[0] + random.uniform(-0.6, 0.6), pos[1], pos[2] + random.uniform(-0.6, 0.6)],
                                            "until": time.monotonic() + 30}
            self.next_pick += 1

    def best_weapon(self, p: Player) -> str:
        """What a rarity upgrade goes to: the weapon in hand if it can still grow, else the strongest that can."""
        hand = p.weapons.get(p.slot)
        if hand and hand != "he" and rarity(p, hand) != "legendary":
            return hand
        names = [n for n in p.weapons.values() if n != "he" and rarity(p, n) != "legendary"]
        return max(names, key=lambda n: D.W[n]["price"], default="")

    def upgrade(self, p: Player, name: str) -> bool:
        """One rarity step up for a weapon the player has."""
        if not name or name not in p.ammo:
            return False
        r = rarity(p, name)
        i = D.RARITIES.index(r)
        if i >= len(D.RARITIES) - 1:
            return False
        p.winfo.setdefault(name, {"rarity": r, "mods": []})["rarity"] = D.RARITIES[i + 1]
        self.send(p, {"t": "upgraded", "w": name, "r": D.RARITIES[i + 1]})
        if D.RARITIES[i + 1] == "legendary":
            self.stat(p.uid, "legend", 1, False)
        return True

    def upgrade_cost(self, p: Player, name: str) -> int:
        i = D.RARITIES.index(rarity(p, name))
        if i >= len(D.UPGRADE_PRICE):
            return 0
        return max(D.UPGRADE_MIN, int((D.W[name]["price"] or 1500) * D.UPGRADE_PRICE[i]))

    def give(self, p: Player, item: str, rar: str | None = None) -> None:
        """Put a weapon in its slot (two main weapons: the free slot, or the one in hand)."""
        w = D.W[item]
        slot = w["slot"]
        if slot == 1:
            slot = 1 if 1 not in p.weapons else 5 if 5 not in p.weapons else (p.slot if p.slot in (1, 5) else 1)
        self.clear_slot(p, slot)
        p.weapons[slot] = item
        p.ammo[item] = [w["mag"], w["res"]]
        p.winfo[item] = {"rarity": rar or w.get("rar", "common"), "mods": []}
        p.slot, p.reload_until = slot, 0.0

    def refill(self, p: Player, share: float = 1.0) -> None:
        for name, a in p.ammo.items():
            res = D.W[name]["res"]
            if res > 0:
                a[1] = max(a[1], int(res * share))

    def open_crate(self, p: Player, it: dict) -> None:
        """A crate everyone takes from once (walking over it or E): what was inside goes back to the player in detail."""
        k, got = it["kind"], {"t": "got", "k": it["kind"]}
        if k == "ammo_crate":
            self.refill(p)
            got["k"] = "ammo"
        elif k == "stash":                                    # a hidden stash: money, grenades, sometimes an upgrade
            ST = D.STASH
            m = ST["money"][0] + ST["money"][1] * self.wave
            self.pay(p, m)
            p.nades = min(4, p.nades + ST["nades"]); p.weapons[4] = "he"
            got.update(m=m, n=ST["nades"])
            if random.random() < ST["upgrade"]:
                got["u"] = int(self.upgrade(p, self.best_weapon(p)))
        elif k == "supply":                                   # ammunition, armour, money, sometimes an upgrade
            self.refill(p)
            a0 = p.armor
            p.armor = min(100, p.armor + D.SUPPLY_LOOT["armor"])
            m = D.SUPPLY_LOOT["money"][0] + D.SUPPLY_LOOT["money"][1] * self.wave
            self.pay(p, m)
            got.update(m=m, a=p.armor - a0, am=1)
            if random.random() < 0.25:
                got["u"] = int(self.upgrade(p, self.best_weapon(p)))
        it["takers"].add(p.id)
        self.send(p, got)

    def pick_up(self, now: float) -> None:
        for pid, it in list(self.pickups.items()):
            for p in self.players.values():
                k = it["kind"]
                if not p.alive or math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) > (CRATE_RANGE if k in CRATES else 1.3):
                    continue
                if "takers" in it:                                    # everyone takes from it once
                    if p.id in it["takers"]:
                        continue
                    if k in CRATES:
                        if math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) > CRATE_RANGE:
                            continue
                        self.open_crate(p, it)
                        continue
                    elif k == "upgrade":
                        if not self.upgrade(p, self.best_weapon(p)):
                            continue
                    elif k == "plate":                                # a boss's heavy armour plate: full armour and a helmet
                        if p.armor >= 100 and p.helmet:
                            continue
                        p.armor, p.helmet = 100, True
                        self.send(p, {"t": "got", "k": "plate"})
                    elif k.startswith("w:"):
                        name = k[2:]
                        if name in p.ammo:
                            if not self.upgrade(p, name):
                                continue
                        elif self.free_slot(p, name):
                            self.put(p, name, it, keep_hand=True)
                        else:
                            continue                                 # the slot is taken: E swaps (see on_pick)
                    it["takers"].add(p.id)
                    continue
                if k.startswith("w:"):                                # a weapon on the ground: walk over it into a free slot
                    name = k[2:]
                    if name in p.ammo or not self.free_slot(p, name) or (it.get("by") == p.id and now - it.get("at", 0) < 3):
                        continue
                    self.put(p, name, it, keep_hand=True)
                    del self.pickups[pid]
                    break
                if k == "medkit":
                    if p.hp >= p.max_hp:
                        continue
                    p.hp = min(p.max_hp, p.hp + 45)
                elif k == "armor":
                    p.armor = min(100, p.armor + 50)
                elif k == "ammo":
                    self.refill(p)
                elif k == "money":
                    self.pay(p, 200 + self.wave * 20)
                elif k in ("damage", "rapid"):
                    p.boost[k] = now + BOOST_TIME
                elif k == "maxhp":
                    p.hp_bonus += 10; self.apply_class(p); p.hp = min(p.max_hp, p.hp + 10)
                elif k == "plate":
                    if p.armor >= 100 and p.helmet:
                        continue
                    p.armor, p.helmet = 100, True
                elif k not in ("medkit", "armor", "ammo", "money", "damage", "rapid"):
                    continue
                del self.pickups[pid]
                self.send(p, {"t": "got", "k": k})
                break

    # ---- weapons on the ground: drop (G), pick up (E), what falls when you fall ----
    def target_slot(self, p: Player, name: str) -> int:
        slot = D.W[name]["slot"]
        if slot == 1:
            slot = 1 if 1 not in p.weapons else 5 if 5 not in p.weapons else (p.slot if p.slot in (1, 5) else 1)
        return slot

    def free_slot(self, p: Player, name: str) -> bool:
        """Is there room for this weapon without throwing anything away (a starter pistol or knife counts as room)?"""
        slot = self.target_slot(p, name)
        return slot not in p.weapons or p.weapons[slot] == D.STARTERS.get(slot)

    def drop_weapon(self, p: Player, slot: int, at=None, toss: bool = False) -> None:
        """A weapon leaves its slot and lies on the ground with its rarity, modifications and ammunition; a starter comes back."""
        name = p.weapons.pop(slot, None)
        if not name:
            return
        am, info = p.ammo.pop(name, None), p.winfo.pop(name, None)
        if name != D.STARTERS.get(slot) and name != "he":
            x, y, z = at or p.pos
            if toss:
                nx, nz = x + math.sin(p.yaw) * 1.1, z - math.cos(p.yaw) * 1.1
                if self.map.ground(nx, nz) <= y + 0.3:
                    x, z = nx, nz
            self.pickups[self.next_pick] = {"kind": "w:" + name, "pos": [x, self.map.ground(x, z), z], "until": time.monotonic() + D.WEAPON_DROP_TIME,
                                            "am": list(am) if am else None, "info": info, "by": p.id if toss else 0, "at": time.monotonic()}
            self.next_pick += 1
        st = D.STARTERS.get(slot)
        if st and st not in p.ammo:
            p.weapons[slot] = st
            p.ammo[st] = [D.W[st]["mag"], D.W[st]["res"]]
        if p.slot not in p.weapons:
            p.slot = next((s for s in (1, 5, 2, 3) if s in p.weapons), 3)
            p.reload_until = 0.0

    def clear_slot(self, p: Player, slot: int) -> None:
        """Make a slot empty for a new weapon: a bought or found one falls to the ground, a starter steps aside."""
        if slot in p.weapons:
            self.drop_weapon(p, slot)
        st = p.weapons.pop(slot, None)
        if st:
            p.ammo.pop(st, None); p.winfo.pop(st, None)

    def put(self, p: Player, name: str, it: dict, keep_hand: bool = False) -> None:
        """A weapon from the ground into its slot (what was there falls, a starter just steps aside)."""
        slot = self.target_slot(p, name)
        self.clear_slot(p, slot)
        w = D.W[name]
        p.weapons[slot] = name
        p.ammo[name] = list(it["am"]) if it.get("am") else [w["mag"], w["res"]]
        p.winfo[name] = dict(it["info"]) if it.get("info") else {"rarity": w.get("rar", "common"), "mods": []}
        if not keep_hand or p.slot not in p.weapons:
            p.slot, p.reload_until = slot, 0.0
        self.send(p, {"t": "gotw", "w": name, "s": slot})

    def on_drop(self, p: Player, now: float) -> None:
        name = p.weapons.get(p.slot)
        if not standing(p) or not name or name == D.STARTERS.get(p.slot) or name == "he":
            return
        self.drop_weapon(p, p.slot, toss=True)

    def on_pick(self, p: Player, iid, now: float) -> None:
        """E near a weapon: take it, the one in its slot falls in its place."""
        try:
            iid = int(iid)
        except (TypeError, ValueError):
            return
        it = self.pickups.get(iid)
        if standing(p) and it and it["kind"] in CRATES and "takers" in it and p.id not in it["takers"]                 and math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) <= D.PICK_RANGE + 0.5:
            return self.open_crate(p, it)
        if not standing(p) or not it or not it["kind"].startswith("w:") or math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) > D.PICK_RANGE + 0.5:
            return
        name = it["kind"][2:]
        if name not in D.W:
            return
        if "takers" in it:                                        # a boss's gift: everyone takes their own
            if p.id in it["takers"]:
                return
            if name in p.ammo:
                if self.upgrade(p, name):
                    it["takers"].add(p.id)
                return
            it["takers"].add(p.id)
            self.put(p, name, {"info": {"rarity": D.W[name].get("rar", "common"), "mods": []}})
            return
        if name in p.ammo:
            return
        del self.pickups[iid]
        self.put(p, name, it)

    # ---- shooting ----
    def aim(self, p: Player, m: dict):
        try:
            o = [float(v) for v in m["o"]]
            d = [float(v) for v in m["d"]]
        except (KeyError, TypeError, ValueError):
            return None, None
        if math.dist(o, (p.pos[0], p.eye, p.pos[2])) > 2.0:
            o = [p.pos[0], p.eye, p.pos[2]]
        n = math.sqrt(sum(v * v for v in d)) or 1
        return o, [v / n for v in d]

    def trace(self, o, ray, far: float, skip=()):
        """Zombies along a ray, nearest first: [(t, zombie, part)] before the wall."""
        out = []
        for zb in self.zombies.values():
            if zb.id in skip or abs(zb.pos[0] - o[0]) > far + 2 or abs(zb.pos[2] - o[2]) > far + 2:
                continue
            best = None
            for part, lo, hi in zb.boxes():
                t = ray_box(o, ray, lo, hi)
                if t is not None and t < far and (best is None or t < best[0]):
                    best = (t, zb, part)
            if best:
                out.append(best)
        return sorted(out, key=lambda x: x[0])

    def on_fire(self, p: Player, m: dict, now: float) -> None:
        name = p.weapons.get(p.slot)
        if not standing(p) or not name or name == "he" or p.reload_until or self.phase == "gameover":
            return
        w = spec(p, name)
        heavy = bool(m.get("hv")) and w["type"] == "melee"
        if heavy:
            w["dmg"], w["range"], w["arc"] = w["dmg"] * w.get("heavy", 1.8), w["range"] * 1.15, w.get("arc", 0.9) * 1.2
            w["knock"] = max(w.get("knock", 2.5), 5)
        rate = w["rate"] * (1.6 if heavy else 1) * (0.66 if getattr(p, "boost", {}).get("rapid") else 1) * (D.ADRENALINE["rate"] if p.boost.get("adren") else 1)
        if w.get("spin"):                                        # the barrels spin up first
            if now - p.last_fire > 0.35:
                p.spin_start = now
            spun = now - getattr(p, "spin_start", now)
            rate *= 3 if spun < w["spin"] * 0.5 else 1.8 if spun < w["spin"] else 1
        if now - p.last_fire < rate * 0.8:
            return
        if w["mag"]:
            if p.ammo[name][0] <= 0:
                return
            p.ammo[name][0] -= 1
        p.last_fire = now
        o, d = self.aim(p, m)
        if not o:
            return
        ends = self.fire_kind(p, w, o, d)
        for q in self.players.values():
            if q is not p:
                self.send(q, {"t": "shot", "id": p.id, "w": name, "o": [round(v, 2) for v in o], "e": ends[:3], "hv": int(heavy)})

    def ignite(self, p: Player, zb: Zombie, burn) -> None:
        zb.burn_until, zb.burn_dps, zb.burn_by = time.monotonic() + burn[1], max(zb.burn_dps if zb.burn_until > time.monotonic() else 0, burn[0]), p.id

    def fire_kind(self, p: Player, w: dict, o, d) -> list:
        """Damage for one shot by the fire type; returns the end points for tracers."""
        now = time.monotonic()
        if w["type"] == "proj":                                  # a grenade or a plasma ball flies on its own
            sp = w["speed"]
            self.projs.append({"k": w["proj"], "p": [o[i] + d[i] * 0.6 for i in range(3)], "v": [d[i] * sp for i in range(3)], "g": w["grav"],
                               "by": p.id, "dmg": w["dmg"], "r": w["radius"], "ttl": w["range"] / sp + 0.5})
            return []
        if w["type"] == "cone":                                  # flames: everything in front, close, in sight
            for zb in list(self.zombies.values()):
                c = (zb.pos[0], zb.pos[1] + 0.9 * zb.size, zb.pos[2])
                v = [c[i] - o[i] for i in range(3)]
                dist = math.sqrt(sum(x * x for x in v)) or 1
                if dist > w["range"] + 0.3 * zb.size:
                    continue
                if sum(v[i] / dist * d[i] for i in range(3)) < math.cos(w["cone"]) or not self.los(o, c):
                    continue
                self.ignite(p, zb, w["burn"])
                self.hit_zombie(p, zb, w["dmg"], False, raw=True)
            return [[round(o[i] + d[i] * w["range"], 2) for i in range(3)]]
        if w["type"] == "chain":                                 # lightning: the first enemy on the ray, then jumps
            far = self.map.wall_dist(o, d, w["range"])
            hits = self.trace(o, d, far)
            if not hits:
                return [[round(o[i] + d[i] * far, 2) for i in range(3)]]
            t, zb, part = hits[0]
            pts = [round(v, 2) for v in o] + [round(o[i] + d[i] * t, 2) for i in range(3)]
            done, dmg, cur = {zb.id}, w["dmg"], zb
            first = True
            for _ in range(w["chains"]):
                was = list(cur.pos)
                cur.shock_until = now + 0.35
                self.hit_zombie(p, cur, dmg, first and part == "head", part=part if first else None, src="gun" if first else "proc")
                if cur.id in self.zombies and not cur.boss and cur.state not in ("charge", "fuse"):
                    cur.state, cur.state_until = "stagger", now + 0.25
                first = False
                dmg *= 0.85
                nxt = min((z2 for z2 in self.zombies.values() if z2.id not in done and math.dist(z2.pos, was) < w["jump"]),
                          key=lambda z2: math.dist(z2.pos, was), default=None)
                if not nxt:
                    break
                done.add(nxt.id)
                pts += [round(nxt.pos[0], 2), round(nxt.pos[1] + 1.1 * nxt.size, 2), round(nxt.pos[2], 2)]
                cur = nxt
            self.fx.append(["e"] + pts)
            return [pts[3:6]]
        if w["type"] == "melee":
            yaw = math.atan2(d[0], -d[2]) if abs(d[0]) + abs(d[2]) > 1e-6 else p.yaw
            for zb in list(self.zombies.values()):
                dx, dz = zb.pos[0] - p.pos[0], zb.pos[2] - p.pos[2]
                dist = math.hypot(dx, dz)
                if dist <= w["range"] + 0.3 * zb.size and abs(zb.pos[1] - p.pos[1]) < 1.6 * max(1, zb.size):
                    ang = math.atan2(dx, -dz) - yaw
                    ang = (ang + math.pi) % (2 * math.pi) - math.pi
                    if abs(ang) <= w.get("arc", 0.9):
                        if self.hit_zombie(p, zb, w["dmg"], False, knock=w.get("knock", 2.5)) and w.get("leech") and p.alive:
                            p.hp = min(p.max_hp, p.hp + w["leech"])          # the butcher's cleaver heals a little
            return []
        rays = [d]
        if w["type"] == "pellets":
            rays = []
            for _ in range(w["pellets"]):
                v = [d[i] + random.uniform(-w["cone"], w["cone"]) for i in range(3)]
                nn = math.sqrt(sum(x * x for x in v)) or 1
                rays.append([x / nn for x in v])
        ends = []
        for ray in rays:
            far = self.map.wall_dist(o, ray, w["range"])
            bh = self.barrel_hit(o, ray, far)
            if bh and not any(t < bh[0] for t, _, _ in self.trace(o, ray, far)[:1]):
                self.blow_barrel(bh[1], p)
                far = bh[0]
            hits = self.trace(o, ray, far)[: w.get("pierce", 1)]
            fo = D.FALLOFF.get(w.get("cat", ""))
            for i, (t, zb, part) in enumerate(hits):
                fall = 1.0 if not fo or t <= fo[0] else max(fo[2], 1 - (1 - fo[2]) * (t - fo[0]) / (fo[1] - fo[0]))
                self.hit_zombie(p, zb, w["dmg"] * (0.8 ** i) * fall, part == "head", knock=1.2 if w["type"] == "pellets" else 0, part=part, pierce_armor=w.get("ap", 0))
                if w.get("burn") and zb.id in self.zombies:
                    self.ignite(p, zb, w["burn"])
            if hits and w.get("pierce", 1) == 1:
                far = hits[0][0]
            ends.append([round(o[i] + ray[i] * far, 2) for i in range(3)])
        return ends

    def grenades(self, now: float, dt: float) -> None:
        """Grenades fly like in a match; the explosion hurts zombies (never players)."""
        for g in list(self.nades):
            for _ in range(3):
                h = dt / 3
                g["v"][1] -= 14 * h
                nx, ny, nz = g["p"][0] + g["v"][0] * h, g["p"][1] + g["v"][1] * h, g["p"][2] + g["v"][2] * h
                if self.map.ground(nx, g["p"][2]) > ny:
                    g["v"][0] *= -0.45; nx = g["p"][0]
                if self.map.ground(g["p"][0], nz) > ny:
                    g["v"][2] *= -0.45; nz = g["p"][2]
                gy = self.map.ground(nx, nz)
                if ny < gy + 0.08:
                    ny = gy + 0.08; g["v"][1] = abs(g["v"][1]) * 0.35; g["v"][0] *= 0.7; g["v"][2] *= 0.7
                g["p"] = [nx, ny, nz]
            if now >= g["at"]:
                self.nades.remove(g)
                self.explode(g["p"], D.W["he"]["radius"], D.W["he"]["dmg"], self.players.get(g["by"]))

    def explode(self, at, radius: float, dmg: float, owner: Player | None, kind: str = "he") -> None:
        for bid, bp_ in list(getattr(self, "barrels", {}).items()):          # barrels go off in a chain
            if math.dist(bp_, at) < radius * 0.8 and bid in self.barrels:
                self.blow_barrel(bid, owner)
        for zb in list(self.zombies.values()):
            dd = math.dist((zb.pos[0], zb.pos[1] + 0.9, zb.pos[2]), at)
            if dd < radius and owner:
                self.hit_zombie(owner, zb, dmg * (1 - dd / radius * 0.7), False, knock=4 * (1 - dd / radius), src="boom")
        self.fx.append(["x", round(at[0], 2), round(at[1], 2), round(at[2], 2), radius, kind])
        self.all({"t": "boom", "p": [round(v, 2) for v in at], "small": 1})

    # ---- the shop ----
    def buy_ok(self, p: Player, now: float) -> bool:
        """In survival you buy anywhere, between waves and in the first seconds of a wave."""
        return p.alive and (self.phase == "prep" or (self.phase == "wave" and now - self.round_start < BUY_GRACE))

    def ammo_cost(self, p: Player, name: str) -> int:
        w = D.W[name]
        if w["res"] <= 0 or p.ammo.get(name, [0, 0])[1] >= w["res"]:
            return 0
        return w["ammo"]

    def on_buy(self, p: Player, item: str, now: float) -> None:
        if item.startswith("wskin:"):                            # a weapon skin you have opened (or none)
            k = item[6:]
            if k == "" or k in p.wskins:
                p.wskin = k
                if self.profiles:
                    self.profiles.add(p.uid, 0, {"wskin": k})
            return
        if not self.buy_ok(p, now):
            return self.send(p, {"t": "msg", "k": "no_buy_pve"})

        def take(price: int) -> bool:
            if p.money < price:
                self.send(p, {"t": "msg", "k": "no_money"})
                return False
            p.money -= price
            return True
        if item.startswith("ammo:"):                             # a full reserve for one weapon
            name = item[5:]
            cost = self.ammo_cost(p, name) if name in p.ammo else 0
            if cost and take(cost):
                p.ammo[name][1] = D.W[name]["res"]
            return
        if item == "ammo_all":                                   # every weapon at once, a bit cheaper
            cost = int(sum(self.ammo_cost(p, n) for n in p.ammo) * 0.85)
            if cost and take(cost):
                self.refill(p)
            return
        if item.startswith("mod:"):                              # a modification for a weapon you carry
            _, name, mod = (item.split(":") + ["", ""])[:3]
            M = D.MODS.get(mod)
            if not M or name not in p.ammo or mod in mods(p, name) or self.level(p) < M["lvl"]:
                return
            if (D.W[name]["type"] == "melee" and mod not in D.MELEE_MODS) or (mod in ("mag", "fast") and not D.W[name]["mag"]):
                return
            if take(M["price"]):
                p.winfo.setdefault(name, {"rarity": rarity(p, name), "mods": []}).setdefault("mods", []).append(mod)
            return
        if item.startswith("cls:"):                              # the class: free, between waves
            name = item[4:]
            if name in D.CLASSES and name != p.cls and self.phase in ("prep", "warmup") and self.level(p) >= D.CLASS_LVL[name]:
                p.cls, p.ab_cd = name, 0.0
                self.apply_class(p)
                p.hp = p.max_hp
                p.armor = max(p.armor, D.CLASSES[name]["armor"])
            return
        if item.startswith("up:"):                               # one rarity step for a weapon you carry
            name = item[3:]
            cost = self.upgrade_cost(p, name) if name in p.ammo else 0
            if cost and take(cost):
                self.upgrade(p, name)
            return
        if item == "he":
            if p.nades < 4 and take(D.W["he"]["price"]):
                p.nades += 1
                p.weapons[4] = "he"
            return
        if item in D.GEAR:
            if item == "armor" and p.armor < 100 and take(D.GEAR["armor"]["price"]):
                p.armor = min(100, p.armor + 50)
            elif item == "helmet" and not (p.armor >= 100 and p.helmet) and take(D.GEAR["helmet"]["price"]):
                p.armor, p.helmet = 100, True
            elif item == "medkit" and p.hp < p.max_hp and take(D.GEAR["medkit"]["price"]):
                p.hp = min(p.max_hp, p.hp + (75 if p.cls == "medic" else 50))
            return
        w = D.W.get(item)
        if not w or w["cat"] == "grenade" or w.get("unique") or w["price"] <= 0 or item in p.ammo:
            return
        if self.level(p) < w.get("lvl", 0):
            return self.send(p, {"t": "msg", "k": "locked"})
        if take(w["price"]):
            self.give(p, item)

    def on_message(self, p: Player, m: dict) -> None:
        k = m.get("t")
        if k in ("plant", "defuse", "team"):
            return
        if k == "ability":
            return self.on_ability(p, time.monotonic())
        if k == "use":
            return self.on_use(p, time.monotonic())
        if k == "build":
            return self.on_build(p, m, time.monotonic())
        if k == "perk":
            return self.on_perk(p, str(m.get("k") or ""))
        if k == "drop":
            return self.on_drop(p, time.monotonic())
        if k == "pick":
            return self.on_pick(p, m.get("id"), time.monotonic())
        if k == "st" and getattr(p, "down", False):             # a fallen player cannot crawl away
            try:
                p.yaw = float(m.get("a", [0, 0])[0]) % (2 * math.pi)
            except (TypeError, ValueError, IndexError):
                pass
            return
        if k == "reload":
            name = p.weapons.get(p.slot)
            if p.alive and name in p.ammo and not p.reload_until and D.W[name]["reload"]:
                a = p.ammo[name]
                if a[0] < self.mag_size(p, name) and (a[1] != 0):
                    p.reload_until = time.monotonic() + spec(p, name)["reload"]
            return
        if k == "slot":
            s = int(m.get("s") or 0)
            if s in p.weapons and s != p.slot and not (s == 4 and p.nades <= 0):
                p.slot, p.reload_until = s, 0.0
            return
        super().on_message(p, m)

    def on_nade(self, p: Player, m: dict, now: float) -> None:
        if not standing(p) or p.nades <= 0 or now - p.last_fire < 0.6:
            return
        try:
            v = [float(x) for x in m["v"]]
        except (KeyError, TypeError, ValueError):
            return
        n = math.sqrt(sum(x * x for x in v)) or 1
        speed = min(n, 17.0)
        p.nades -= 1
        p.last_fire = now
        if p.nades <= 0 and p.slot == 4:
            p.slot = 1 if 1 in p.weapons else 2
        self.nades.append({"p": [p.pos[0], p.eye, p.pos[2]], "v": [x / n * speed for x in v], "at": now + 1.6, "by": p.id})

    def leave(self, p: Player) -> None:
        self.save(p)
        self.players.pop(p.id, None)
        self.all({"t": "msg", "k": "leave", "n": p.nick})

    # ---- snapshots ----
    def me_view(self, p: Player, now: float) -> dict:
        name = p.weapons.get(p.slot, "")
        return {"id": p.id, "team": p.team, "alive": int(p.alive), "hp": p.hp, "max": getattr(p, "max_hp", 100), "ar": p.armor, "hm": int(p.helmet), "kit": 0, "$": p.money,
                "w": {str(s): n for s, n in p.weapons.items()}, "slot": p.slot, "am": p.ammo.get(name, [0, 0]) if name != "he" else [p.nades, 0],
                "ams": p.ammo, "wi": p.winfo, "nades": p.nades, "rl": round(max(0.0, p.reload_until - now), 2),
                "bomb": 0, "pl": 0, "zone": "c", "boost": {k: round(t - now, 1) for k, t in getattr(p, "boost", {}).items()},
                "cls": p.cls, "cd": round(max(0.0, p.ab_cd - now), 1), "down": round(max(0.0, p.down_until - now), 1) if p.down else 0,
                "spd": round(D.CLASSES[p.cls]["speed"] * (D.ADRENALINE["speed"] if p.boost.get("adren") else 1) * (1 + D.PERKS["speed"] * p.perks.get("speed", 0)), 2),
                "wsk": p.wskin, "wsks": sorted(p.wskins), "lv": self.level(p), "xp": list(D.level_of(p.xp)[1:]) if self.profiles else [0, 0], "perks": p.perks, "po": p.perk_offer,
                "bl": {k: sum(1 for b in self.builds.values() if b["by"] == p.id and b["k"] == k) for k in D.BUILDS},
                "blim": {k: self.build_limit(p, k) for k in D.BUILDS}, "bpr": {k: self.build_price(p, k) for k in D.BUILDS},
                "rev": round(p.rev["prog"] / (D.REVIVE_TIME * (0.5 if p.cls == "medic" else 1)), 2) if p.rev["t"] and now - p.rev["last"] < 0.5 else 0}

    def snapshot(self, now: float) -> None:
        tl = max(0.0, self.phase_end - now) if self.phase in ("prep", "gameover") else 0.0
        zs = [[z.id, z.kind, round(z.pos[0], 2), round(z.pos[1], 2), round(z.pos[2], 2), round(z.yaw, 2), round(z.hp / z.max, 2), z.state, int(z.elite),
               ("b" if z.burn_until > now else "") + ("e" if z.shock_until > now else "")] for z in self.zombies.values()]
        bz = next((z for z in self.zombies.values() if z.boss), None)
        bds = [[b["id"], b["k"], round(b["pos"][0], 2), round(b["pos"][1], 2), round(b["pos"][2], 2), round(b["hp"] / b["max"], 2), round(b["aim"], 2),
                round(b["ammo"] / D.BUILDS["turret"]["ammo"], 2) if b["k"] == "turret" else 1, b["by"], round(b.get("yaw", 0.0), 2)] for b in self.builds.values()]
        downs = [[q.id, round(q.down_until - now, 1)] for q in self.players.values() if q.down]
        cls = {q.id: q.cls for q in self.players.values()}
        boss = [bz.id, bz.kind, round(bz.hp / bz.max, 3), bz.phase] if bz else None
        prs = [[pr["k"], round(pr["p"][0], 2), round(pr["p"][1], 2), round(pr["p"][2], 2)] for pr in self.projs]
        pools = [[round(pl["p"][0], 2), round(pl["p"][1], 2), round(pl["p"][2], 2), pl["r"], round(pl["until"] - now, 1)] for pl in self.pools]
        fx, self.fx = self.fx[-80:], []
        picks = [[i, it["kind"], round(it["pos"][0], 2), round(it["pos"][1], 2), round(it["pos"][2], 2),
                  (it.get("info") or {}).get("rarity") or (D.W.get(it["kind"][2:], {}).get("rar", "common") if it["kind"].startswith("w:") else ""),
                  sorted(it["takers"]) if "takers" in it else 0] for i, it in self.pickups.items()]
        nades = [[round(v, 2) for v in g["p"]] for g in self.nades]
        base = [[q.id, q.team, int(q.alive), round(q.pos[0], 2), round(q.pos[1], 2), round(q.pos[2], 2), round(q.yaw, 3), round(q.pitch, 3),
                 int(q.crouch), q.weapons.get(q.slot, ""), q.nick, q.skin, getattr(q, "wskin", "")] for q in self.players.values()]
        table = [[q.id, q.kills, q.deaths, q.money, q.hp] for q in self.players.values()]
        left = len(self.queue) + len(self.zombies)
        buy = int(self.phase == "prep" or (self.phase == "wave" and now - self.round_start < BUY_GRACE))
        for p in list(self.players.values()):
            self.send(p, {"t": "s", "mode": "pve", "ph": self.phase, "tl": round(tl, 1), "wave": self.wave, "left": left, "buy": buy,
                          "sc": {"t": 0, "ct": 0}, "rd": self.wave, "b": {"st": "none", "p": None}, "n": nades, "ps": base, "me": self.me_view(p, now),
                          "tb": table, "z": zs, "pk": picks, "pr": prs, "pools": pools, "fx": fx, "boss": boss, "bd": bds, "dn": downs, "cl": cls, "ev": self.event, "brl": list(getattr(self, "barrels", {}).keys()),
                          "heli": [round(v, 2) for v in self.heli["pos"]] + [round(self.heli["yaw"], 2)] if self.heli else None, "hunt": self.hunt_id})
