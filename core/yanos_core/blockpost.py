"""Blockpost: a small online shooter for a computer (blocky 3D, drawn by the page with WebGL).

Two teams on one small map with one bomb site: the attack plants the bomb or takes out the defence, the defence
stops them or defuses it. Every round starts with a few seconds to buy (pistols, a shotgun, an SMG, a rifle, a sniper
rifle, armour, a grenade, a defuse kit). No bots: rounds run when both teams have a player; until then it is a warm-up
where you come back after a few seconds.

The server keeps the rules: money, ammunition, fire rate, damage (the shot is traced through the map and the players
here), the bomb and the grenades. Clients send where they are (checked for speed and walls) and where they shoot.
One room for everybody (up to 10 players); the loop runs only while someone is connected.
"""
from __future__ import annotations

import asyncio
import json
import math
import random
import re
import time

from starlette.responses import JSONResponse
from starlette.routing import Route, WebSocketRoute
from starlette.websockets import WebSocket, WebSocketDisconnect

from .auth import origin_ok

UNIT = 0.5                      # one height step of the map, metres
EYE, EYE_CROUCH = 1.62, 1.2
TICK = 1 / 15
MAX_PLAYERS = 10
FREEZE, ROUND, BOMB_TIME, OVER_TIME = 10.0, 105.0, 35.0, 5.0
PLANT_TIME, DEFUSE_TIME, DEFUSE_KIT = 3.2, 7.0, 3.5
BUY_WINDOW = 30.0
WIN_ROUNDS, HALF = 7, 6
START_MONEY, MAX_MONEY = 800, 12000
WARMUP_MONEY = 10000

# range: how far a shot goes; fall: (from, to, share) — damage falls off from "from" metres down to "share" at "to";
# the knife hits everything in an arc in front (reach and half-angle), a heavy cut (RMB) is slower and harder
WEAPONS = {
    "knife":   {"slot": 3, "price": 0,    "dmg": 45,  "rate": 0.55, "mag": 0,  "res": 0,   "reload": 0,   "range": 2.7, "arc": 0.8, "heavy": 2.0, "type": "melee"},
    "pistol":  {"slot": 2, "price": 0,    "dmg": 26,  "rate": 0.15, "mag": 12, "res": 36,  "reload": 2.2, "range": 60, "fall": (14, 45, 0.6)},
    "deagle":  {"slot": 2, "price": 650,  "dmg": 54,  "rate": 0.4,  "mag": 7,  "res": 35,  "reload": 2.3, "range": 70, "fall": (22, 60, 0.7)},
    "smg":     {"slot": 1, "price": 1250, "dmg": 21,  "rate": 0.075, "mag": 30, "res": 120, "reload": 2.6, "range": 45, "fall": (10, 35, 0.5)},
    "shotgun": {"slot": 1, "price": 1100, "dmg": 17,  "rate": 0.9,  "mag": 7,  "res": 28,  "reload": 3.0, "range": 22, "pellets": 8, "cone": 0.07, "fall": (5, 18, 0.25)},
    "rifle":   {"slot": 1, "price": 2700, "dmg": 33,  "rate": 0.1,  "mag": 30, "res": 90,  "reload": 2.5, "range": 80, "fall": (35, 80, 0.75)},
    "sniper":  {"slot": 1, "price": 4500, "dmg": 115, "rate": 1.4,  "mag": 5,  "res": 20,  "reload": 3.4, "range": 120},
    "he":      {"slot": 4, "price": 300,  "dmg": 98,  "rate": 1.0,  "mag": 1,  "res": 0,   "reload": 0,   "range": 0},
}
ITEM_TIME = 60.0                # a dropped weapon lies this long
PICK_RANGE = 2.0                # how near you must be to pick one up with E
GEAR = {"armor": 650, "helmet": 1000, "kit": 400, "ammo": 100}
SKINS = ("classic", "soldier", "ninja", "medic", "knight", "pirate", "robot", "farmer")
KILL_MONEY = {"knife": 1500, "shotgun": 900, "smg": 600, "sniper": 100}
STARTERS = ("knife",)           # never dropped


def falloff(w: dict, t: float) -> float:
    """The share of damage left after t metres."""
    f = w.get("fall")
    if not f or t <= f[0]:
        return 1.0
    return max(f[2], 1.0 - (1.0 - f[2]) * (t - f[0]) / max(0.1, f[1] - f[0]))


def _grid(w: int, h: int, fill_ch: str):
    g = [[fill_ch] * w for _ in range(h)]

    def fill(r0, r1, c0, c1, ch):
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                g[r][c] = ch
    return g, fill


def _sands() -> list[str]:
    """"Sands": the bomb site in the north-west, the defence spawn in the north-east, the attack in the south.
    Routes: the long corridor in the west, the middle with a catwalk up to the site, the right alley, the defence path."""
    g, fill = _grid(36, 40, "#")
    fill(1, 10, 1, 13, "1")                   # the site platform
    fill(3, 7, 3, 9, "a")                     # where the bomb may be planted
    fill(2, 2, 11, 12, "4"); fill(7, 8, 2, 2, "4"); fill(5, 5, 10, 10, "3"); fill(9, 9, 6, 7, "3")
    fill(1, 5, 14, 23, ".")                   # the defence path to the site
    fill(3, 3, 20, 21, "3")
    fill(1, 5, 24, 33, "c")                   # the defence spawn
    fill(6, 30, 16, 19, ".")                  # the middle
    fill(9, 9, 16, 16, "#"); fill(9, 9, 19, 19, "#")
    fill(19, 19, 18, 18, "3")
    fill(11, 13, 7, 15, "4")                  # the catwalk from the middle up to the site
    fill(11, 13, 16, 16, "3"); fill(11, 13, 17, 17, "2"); fill(11, 13, 18, 18, "1")
    fill(11, 30, 1, 4, ".")                   # the long corridor
    fill(23, 23, 1, 1, "#"); fill(23, 23, 4, 4, "#")
    fill(16, 16, 3, 4, "3")
    fill(27, 30, 5, 8, ".")
    fill(6, 30, 27, 30, ".")                  # the right alley: from the attack spawn round to the defence spawn
    fill(12, 12, 27, 27, "#"); fill(12, 12, 30, 30, "#"); fill(16, 16, 28, 28, "3"); fill(22, 23, 30, 30, "4")
    fill(31, 38, 5, 30, "t")                  # the attack spawn
    fill(33, 34, 12, 13, "4"); fill(35, 35, 22, 24, "3")
    fill(38, 38, 27, 29, "z"); fill(30, 30, 1, 2, "z"); fill(20, 21, 29, 30, "z")      # where zombies come from (survival)
    return ["".join(r) for r in g]


def _yard() -> list[str]:
    """"Yard": a compact square — the site in the middle, houses on the sides, a low wall with gaps in the south."""
    g, fill = _grid(32, 30, ".")
    fill(0, 29, 0, 0, "#"); fill(0, 29, 31, 31, "#"); fill(0, 0, 0, 31, "#"); fill(29, 29, 0, 31, "#")
    fill(6, 9, 2, 8, "#"); fill(6, 9, 23, 29, "#"); fill(17, 21, 2, 7, "#"); fill(17, 21, 24, 29, "#")
    fill(10, 15, 12, 19, "a"); fill(12, 12, 14, 14, "3"); fill(14, 14, 17, 18, "3"); fill(10, 10, 19, 19, "4")
    fill(12, 13, 2, 4, "4"); fill(12, 13, 27, 29, "4"); fill(3, 3, 12, 13, "3"); fill(24, 24, 18, 19, "3")
    fill(19, 19, 10, 12, "#"); fill(19, 19, 15, 16, "#"); fill(19, 19, 19, 21, "#")
    fill(24, 28, 3, 13, "t"); fill(1, 5, 20, 29, "c")
    fill(27, 28, 27, 29, "z"); fill(1, 2, 1, 3, "z"); fill(14, 15, 30, 30, "z"); fill(14, 15, 1, 1, "z")
    return ["".join(r) for r in g]


def _depot() -> list[str]:
    """"Depot": two lines of goods wagons with gaps across a station yard, the site in the north-west by the offices."""
    g, fill = _grid(40, 30, ".")
    fill(0, 29, 0, 0, "#"); fill(0, 29, 39, 39, "#"); fill(0, 0, 0, 39, "#"); fill(29, 29, 0, 39, "#")
    fill(8, 9, 5, 30, "6"); fill(8, 9, 12, 13, "."); fill(8, 9, 22, 23, ".")           # wagons (3 m: cover, not climbable)
    fill(18, 19, 9, 34, "6"); fill(18, 19, 16, 17, "."); fill(18, 19, 27, 28, ".")
    fill(12, 12, 8, 9, "3"); fill(14, 15, 20, 20, "3"); fill(13, 13, 30, 31, "3"); fill(4, 5, 15, 16, "4"); fill(24, 25, 24, 25, "4")
    fill(2, 6, 3, 11, "a"); fill(4, 4, 6, 7, "3"); fill(1, 1, 1, 13, "1")
    fill(21, 28, 27, 37, "#"); fill(24, 25, 27, 27, ".")
    fill(2, 6, 30, 37, "c"); fill(23, 28, 4, 20, "t")
    fill(28, 28, 21, 23, "z"); fill(1, 1, 18, 20, "z"); fill(14, 15, 38, 38, "z"); fill(14, 15, 1, 1, "z")
    return ["".join(r) for r in g]


def cell_h(ch: str) -> int:
    if ch == "#":
        return 9
    if ch == "v":                       # a car or a crate (survival maps): 1.5 m, drawn as an object
        return 3
    if ch.isdigit():
        return int(ch)
    return 1 if ch == "a" else 0


class GameMap:
    """One map: heights in steps of 0.5 m — '#' a wall, digits a height, '.' floor, 't' / 'c' the spawns (buy zones),
    'a' the bomb site, 'z' where zombies come from in survival."""

    def __init__(self, key: str, rows: list[str]):
        self.key, self.rows = key, rows
        self.h, self.w = len(rows), len(rows[0])
        cells = lambda ch: [(c + 0.5, r + 0.5) for r in range(self.h) for c in range(self.w) if rows[r][c] == ch]  # noqa: E731
        self.spawns = {"t": cells("t")[::3][:16] or cells(".") or cells("c"), "ct": cells("c")[::3][:16] or cells(".")}
        self.zombie_spawns = cells("z") or cells("t")
        self.props, self.atmo, self.pal = [], {}, {}           # survival maps: objects, light and air, colours

    def ground(self, x: float, z: float) -> float:
        """The top of the column under (x, z), metres (outside the map: a wall)."""
        c, r = int(math.floor(x)), int(math.floor(z))
        if not (0 <= r < self.h and 0 <= c < self.w):
            return 9 * UNIT
        return cell_h(self.rows[r][c]) * UNIT

    def zone(self, x: float, z: float) -> str:
        c, r = int(math.floor(x)), int(math.floor(z))
        return self.rows[r][c] if 0 <= r < self.h and 0 <= c < self.w else "#"

    def wall_dist(self, o, d, limit: float) -> float:
        """How far a ray goes before it meets a column of the map (a 2D walk over the cells, checking heights)."""
        x, y, z = o
        dx, dy, dz = d
        c, r = int(math.floor(x)), int(math.floor(z))
        step_c, step_r = (1 if dx > 0 else -1), (1 if dz > 0 else -1)
        t_dc = abs(1 / dx) if dx else math.inf
        t_dr = abs(1 / dz) if dz else math.inf
        t_c = ((c + 1 - x) if dx > 0 else (x - c)) * t_dc if dx else math.inf
        t_r = ((r + 1 - z) if dz > 0 else (z - r)) * t_dr if dz else math.inf
        t = 0.0
        for _ in range(400):
            if not (0 <= r < self.h and 0 <= c < self.w):
                return t
            top = cell_h(self.rows[r][c]) * UNIT
            t_next = min(t_c, t_r, limit)
            if min(y + dy * t, y + dy * t_next) < top:
                if y + dy * t < top:
                    return t
                return t + (top - (y + dy * t)) / dy if dy < 0 else t_next
            if t_next >= limit:
                return limit
            t = t_next
            if t_c < t_r:
                c += step_c; t_c += t_dc
            else:
                r += step_r; t_r += t_dr
        return t


MAPS = {"sands": GameMap("sands", _sands()), "yard": GameMap("yard", _yard()), "depot": GameMap("depot", _depot())}
PVP_MAPS = ("sands", "yard", "depot")
PVE_MAPS = ("yard", "depot", "city", "factory", "metro", "base", "lab")
from .pve_maps import build as _pve_maps  # noqa: E402  (the survival maps use GameMap from above)
MAPS.update(_pve_maps())
DEFAULT = MAPS["sands"]
MAP, MAP_H, MAP_W = DEFAULT.rows, DEFAULT.h, DEFAULT.w
ground, zone, wall_dist = DEFAULT.ground, DEFAULT.zone, DEFAULT.wall_dist          # the default map (tests, tools)


def ray_box(o, d, lo, hi) -> float | None:
    tmin, tmax = 0.0, math.inf
    for i in range(3):
        if abs(d[i]) < 1e-9:
            if o[i] < lo[i] or o[i] > hi[i]:
                return None
            continue
        a, b = (lo[i] - o[i]) / d[i], (hi[i] - o[i]) / d[i]
        if a > b:
            a, b = b, a
        tmin, tmax = max(tmin, a), min(tmax, b)
        if tmin > tmax:
            return None
    return tmin


class Player:
    def __init__(self, ws: WebSocket, uid: int, nick: str, pid: int):
        self.ws, self.uid, self.nick, self.id = ws, uid, nick, pid
        self.team: str | None = None
        self.pos = [18.0, 0.0, 20.0]
        self.yaw = self.pitch = 0.0
        self.crouch = False
        self.alive = False
        self.hp, self.armor, self.helmet, self.kit = 100, 0, False, False
        self.money = START_MONEY
        self.weapons: dict[int, str] = {}
        self.ammo: dict[str, list[int]] = {}
        self.slot = 2
        self.last_fire = 0.0
        self.reload_until = 0.0
        self.bomb = False
        self.kills = self.deaths = 0
        self.planting = self.defusing = 0.0
        self.last_state = 0.0
        self.dead_at = 0.0
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=64)
        self.skin = "classic"
        self.hurt_at = 0.0                       # when last hit (others see a flinch)

    def give(self, name: str) -> None:
        w = WEAPONS[name]
        self.weapons[w["slot"]] = name
        self.ammo[name] = [w["mag"], w["res"]]

    def reset_kit(self) -> None:
        self.weapons, self.ammo = {}, {}
        self.give("knife"); self.give("pistol")
        self.slot = 2
        self.armor, self.helmet, self.kit = 0, False, False

    @property
    def eye(self) -> float:
        return self.pos[1] + (EYE_CROUCH if self.crouch else EYE)

    def boxes(self):
        """Hit boxes: head, body, legs (lower when crouching)."""
        x, y, z = self.pos
        k = 0.42 if self.crouch else 0.0
        return [("head", (x - 0.16, y + 1.5 - k, z - 0.16), (x + 0.16, y + 1.82 - k, z + 0.16)),
                ("body", (x - 0.26, y + 0.85 - k * 0.6, z - 0.26), (x + 0.26, y + 1.5 - k, z + 0.26)),
                ("legs", (x - 0.22, y, z - 0.22), (x + 0.22, y + 0.85 - k * 0.6, z + 0.22))]


class Room:
    def __init__(self, record, gmap: GameMap = DEFAULT):
        self.map = gmap
        self.players: dict[int, Player] = {}
        self.record = record                    # (uid, kills) at the end of a match -> the Games board
        self.next_id = 1
        self.phase = "warmup"
        self.phase_end = 0.0
        self.round_start = 0.0
        self.score = {"t": 0, "ct": 0}
        self.round = 0
        self.losses = {"t": 0, "ct": 0}
        self.bomb = {"st": "none", "pos": None, "planted_at": 0.0, "by": 0}
        self.nades: list[dict] = []
        self.items: dict[int, dict] = {}        # weapons lying on the ground: id -> {w, pos, am, until}
        self.next_item = 1
        self.task: asyncio.Task | None = None
        self.msg = ""

    # ---- sending ----
    def send(self, p: Player, obj) -> None:
        try:
            p.queue.put_nowait(json.dumps(obj, separators=(",", ":")))
        except asyncio.QueueFull:
            pass                                 # a slow connection skips a snapshot rather than growing a queue

    def all(self, obj) -> None:
        for p in list(self.players.values()):
            self.send(p, obj)

    # ---- joining ----
    def join(self, ws: WebSocket, uid: int, nick: str) -> Player | None:
        if len(self.players) >= MAX_PLAYERS or any(p.uid == uid for p in self.players.values()):
            return None
        p = Player(ws, uid, nick, self.next_id)
        self.next_id += 1
        n_t = sum(1 for x in self.players.values() if x.team == "t")
        n_ct = sum(1 for x in self.players.values() if x.team == "ct")
        p.team = "t" if n_t <= n_ct else "ct"
        p.reset_kit()
        self.players[p.id] = p
        if self.phase == "warmup":
            p.money = WARMUP_MONEY
            self.spawn(p)
        self.all({"t": "msg", "k": "join", "n": nick})
        if not self.task or self.task.done():
            self.task = asyncio.create_task(self.loop())
        return p

    def leave(self, p: Player) -> None:
        self.players.pop(p.id, None)
        if p.bomb and p.alive:
            self.drop_bomb(p)
        self.all({"t": "msg", "k": "leave", "n": p.nick})

    def spawn(self, p: Player) -> None:
        taken = {(round(q.pos[0]), round(q.pos[2])) for q in self.players.values() if q.alive and q is not p}
        spots = [s for s in self.map.spawns[p.team] if (round(s[0]), round(s[1])) not in taken] or self.map.spawns[p.team]
        x, z = random.choice(spots)
        p.pos = [x, self.map.ground(x, z), z]
        p.yaw = 0.0 if p.team == "t" else 1.5 * math.pi      # the attack looks north, the defence west toward the site
        p.pitch = 0.0
        p.alive, p.hp = True, 100
        p.crouch = False
        p.planting = p.defusing = 0.0
        p.reload_until = 0.0
        p.last_state = time.monotonic()
        self.send(p, {"t": "pos", "p": p.pos, "yaw": p.yaw, "sp": 1})

    # ---- the loop ----
    async def loop(self) -> None:
        last = time.monotonic()
        while self.players:
            await asyncio.sleep(TICK)
            now = time.monotonic()
            dt, last = now - last, now
            try:
                self.tick(now, dt)
                self.snapshot(now)
            except Exception:  # noqa: BLE001 — one bad tick must not stop the room
                import logging
                logging.getLogger("yanos.blockpost").exception("tick")
        self.phase, self.score, self.round = "warmup", {"t": 0, "ct": 0}, 0

    def teams_ready(self) -> bool:
        teams = {p.team for p in self.players.values()}
        return "t" in teams and "ct" in teams

    def tick(self, now: float, dt: float) -> None:
        if self.phase == "warmup":
            for p in self.players.values():
                if not p.alive and now - p.dead_at > 3:
                    p.reset_kit(); p.money = WARMUP_MONEY; self.spawn(p)
            if self.teams_ready():
                self.phase, self.phase_end = "starting", now + 5
                self.all({"t": "msg", "k": "starting"})
            return
        if not self.teams_ready():
            self.phase = "warmup"
            self.score, self.round, self.bomb = {"t": 0, "ct": 0}, 0, {"st": "none", "pos": None, "planted_at": 0.0, "by": 0}
            self.all({"t": "msg", "k": "warmup"})
            return
        if self.phase == "starting" and now >= self.phase_end:
            for p in self.players.values():
                p.money, p.kills, p.deaths = START_MONEY, 0, 0
                p.reset_kit()
                p.alive = False
            self.new_round(now)
            return
        if self.phase == "freeze" and now >= self.phase_end:
            self.phase, self.phase_end, self.round_start = "live", now + ROUND, now
        elif self.phase == "live" and now >= self.phase_end:
            self.end_round("ct", "time", now)
        elif self.phase == "planted" and now - self.bomb["planted_at"] >= BOMB_TIME:
            self.explode(now)
        elif self.phase == "over" and now >= self.phase_end:
            if self.score["t"] >= WIN_ROUNDS or self.score["ct"] >= WIN_ROUNDS:
                return self.end_match(now)
            if self.round == HALF:
                self.switch_sides()
            self.new_round(now)
            return
        self.plant_defuse(now, dt)
        self.grenades(now, dt)
        self.items_tick(now)
        if self.phase in ("live", "planted"):
            alive = {"t": 0, "ct": 0}
            for p in self.players.values():
                if p.alive:
                    alive[p.team] += 1
            if not alive["ct"]:
                self.end_round("t", "kill", now)
            elif not alive["t"] and self.phase == "live":
                self.end_round("ct", "kill", now)
        for p in self.players.values():                          # a finished reload
            if p.reload_until and now >= p.reload_until:
                p.reload_until = 0.0
                name = p.weapons.get(p.slot)
                if name:
                    a, need = p.ammo[name], WEAPONS[name]["mag"] - p.ammo[name][0]
                    take = min(need, a[1]); a[0] += take; a[1] -= take

    def new_round(self, now: float) -> None:
        self.round += 1
        self.phase, self.phase_end = "freeze", now + FREEZE
        self.bomb = {"st": "none", "pos": None, "planted_at": 0.0, "by": 0}
        self.nades.clear()
        self.items.clear()
        for p in self.players.values():
            if not p.alive:
                p.reset_kit()
            p.bomb = False
            self.spawn(p)
        ts = [p for p in self.players.values() if p.team == "t"]
        if ts:
            c = random.choice(ts); c.bomb = True; self.bomb["st"] = "carried"; self.bomb["by"] = c.id
        self.all({"t": "round", "n": self.round, "sc": self.score})

    def end_round(self, winner: str, why: str, now: float) -> None:
        self.phase, self.phase_end = "over", now + OVER_TIME
        self.score[winner] += 1
        loser = "ct" if winner == "t" else "t"
        self.losses[winner] = 0
        self.losses[loser] = min(self.losses[loser] + 1, 4)
        for p in self.players.values():
            if p.team == winner:
                p.money += 3250
            else:
                p.money += 1400 + 500 * (self.losses[loser] - 1)
            if p.team == "t" and self.bomb["st"] in ("planted", "exploded", "defused") and self.bomb.get("planter") == p.id:
                p.money += 300
            p.money = min(p.money, MAX_MONEY)
            p.planting = p.defusing = 0.0
        self.all({"t": "end", "w": winner, "why": why, "sc": self.score})

    def end_match(self, now: float) -> None:
        winner = "t" if self.score["t"] > self.score["ct"] else "ct"
        for p in self.players.values():
            self.record(p.uid, p.kills, p.team == winner)
        self.all({"t": "match", "w": winner, "sc": self.score,
                  "table": [{"n": p.nick, "team": p.team, "k": p.kills, "d": p.deaths} for p in self.players.values()]})
        self.score, self.round, self.losses = {"t": 0, "ct": 0}, 0, {"t": 0, "ct": 0}
        self.phase, self.phase_end = "starting", now + 10

    def switch_sides(self) -> None:
        for p in self.players.values():
            p.team = "ct" if p.team == "t" else "t"
            p.money = START_MONEY
            p.alive = False
        self.score = {"t": self.score["ct"], "ct": self.score["t"]}
        self.losses = {"t": 0, "ct": 0}
        self.all({"t": "msg", "k": "half"})

    # ---- the bomb ----
    def drop_bomb(self, p: Player) -> None:
        p.bomb = False
        self.bomb.update(st="dropped", pos=[p.pos[0], self.map.ground(p.pos[0], p.pos[2]), p.pos[2]], by=0)

    def plant_defuse(self, now: float, dt: float) -> None:
        b = self.bomb
        for p in self.players.values():
            if not p.alive:
                continue
            if b["st"] == "dropped" and p.team == "t" and math.dist((p.pos[0], p.pos[2]), (b["pos"][0], b["pos"][2])) < 1.0:
                p.bomb = True; b.update(st="carried", by=p.id, pos=None)
                self.send(p, {"t": "msg", "k": "got_bomb"})
            if p.planting:
                if not (p.bomb and self.phase == "live" and self.map.zone(p.pos[0], p.pos[2]) == "a"):
                    p.planting = 0.0
                elif now - p.planting >= PLANT_TIME:
                    p.planting, p.bomb = 0.0, False
                    b.update(st="planted", pos=[p.pos[0], p.pos[1], p.pos[2]], planted_at=now, by=0, planter=p.id)
                    self.phase = "planted"
                    p.money = min(MAX_MONEY, p.money + 300)
                    self.all({"t": "msg", "k": "planted"})
            if p.defusing:
                if not (self.phase == "planted" and p.team == "ct" and b["pos"] and math.dist(p.pos, b["pos"]) < 1.8):
                    p.defusing = 0.0
                elif now - p.defusing >= (DEFUSE_KIT if p.kit else DEFUSE_TIME):
                    p.defusing = 0.0
                    b["st"] = "defused"
                    self.end_round("ct", "defused", now)

    def explode(self, now: float) -> None:
        b = self.bomb
        b["st"] = "exploded"
        for p in self.players.values():
            if p.alive:
                d = math.dist(p.pos, b["pos"])
                if d < 14:
                    self.damage(None, p, 500 * max(0.0, 1 - d / 14) ** 1.6, "bomb", False)
        self.all({"t": "boom", "p": b["pos"]})
        self.end_round("t", "bomb", now)

    # ---- grenades ----
    def grenades(self, now: float, dt: float) -> None:
        for g in list(self.nades):
            for _ in range(3):                                     # small steps: grenades bounce off the blocks
                h = dt / 3
                g["v"][1] -= 14 * h
                nx, ny, nz = g["p"][0] + g["v"][0] * h, g["p"][1] + g["v"][1] * h, g["p"][2] + g["v"][2] * h
                if self.map.ground(nx, g["p"][2]) > ny:
                    g["v"][0] *= -0.45; nx = g["p"][0]
                if self.map.ground(g["p"][0], nz) > ny:
                    g["v"][2] *= -0.45; nz = g["p"][2]
                gy = self.map.ground(nx, nz)
                if ny < gy + 0.08:
                    ny = gy + 0.08
                    g["v"][1] = abs(g["v"][1]) * 0.35
                    g["v"][0] *= 0.7; g["v"][2] *= 0.7
                g["p"] = [nx, ny, nz]
            if now >= g["at"]:
                self.nades.remove(g)
                owner = self.players.get(g["by"])
                for p in list(self.players.values()):
                    if not p.alive:
                        continue
                    c = (p.pos[0], p.pos[1] + 1.0, p.pos[2])
                    d = math.dist(c, g["p"])
                    if d < 7:
                        v = [c[i] - g["p"][i] for i in range(3)]
                        n = math.sqrt(sum(x * x for x in v)) or 1
                        if self.map.wall_dist(g["p"], [x / n for x in v], d) >= d - 0.3:
                            self.damage(owner, p, WEAPONS["he"]["dmg"] * (1 - d / 7), "he", False)
                self.all({"t": "boom", "p": g["p"], "small": 1})

    # ---- damage ----
    def damage(self, by: Player | None, p: Player, dmg: float, weapon: str, head: bool) -> None:
        if not p.alive:
            return
        if by and by is not p and by.team == p.team:
            return                                                 # no friendly fire
        if p.armor > 0 and (not head or p.helmet) and weapon not in ("bomb",):
            absorbed = min(p.armor, dmg * 0.5)
            p.armor -= int(absorbed)
            dmg -= absorbed
        p.hp -= int(round(dmg))
        p.hurt_at = time.monotonic()
        if by:
            self.send(by, {"t": "hit", "hs": int(head), "k": int(p.hp <= 0)})
        self.send(p, {"t": "hurt", "d": int(dmg), "from": [by.pos[0], by.pos[2]] if by else None})
        if p.hp <= 0:
            p.hp, p.alive, p.dead_at = 0, False, time.monotonic()
            p.deaths += 1
            p.planting = p.defusing = 0.0
            if p.bomb:
                self.drop_bomb(p)
            self.drop_on_death(p)
            if by and by is not p:
                by.kills += 1
                by.money = min(MAX_MONEY, by.money + KILL_MONEY.get(weapon, 300))
            self.all({"t": "kill", "by": by.nick if by else "", "bt": by.team if by else "", "to": p.nick, "tt": p.team, "w": weapon, "hs": int(head)})

    # ---- what a client says ----
    def on_message(self, p: Player, m: dict) -> None:
        now = time.monotonic()
        k = m.get("t")
        if k == "st":
            self.on_state(p, m, now)
        elif k == "fire":
            self.on_fire(p, m, now)
        elif k == "slot":
            s = int(m.get("s") or 0)
            if s in p.weapons and s != p.slot:
                p.slot, p.reload_until = s, 0.0
        elif k == "reload":
            name = p.weapons.get(p.slot)
            if p.alive and name and not p.reload_until and WEAPONS[name]["reload"] and p.ammo[name][1] > 0 and p.ammo[name][0] < WEAPONS[name]["mag"]:
                p.reload_until = now + WEAPONS[name]["reload"]
        elif k == "buy":
            self.on_buy(p, str(m.get("i") or ""), now)
        elif k == "plant":
            p.planting = now if (m.get("on") and p.bomb and p.alive and self.phase == "live" and self.map.zone(p.pos[0], p.pos[2]) == "a") else 0.0
        elif k == "defuse":
            p.defusing = now if (m.get("on") and p.alive and p.team == "ct" and self.phase == "planted") else 0.0
        elif k == "nade":
            self.on_nade(p, m, now)
        elif k == "drop":
            self.on_drop(p, now)
        elif k == "pick":
            self.on_pick(p, m.get("id"), now)
        elif k == "team":
            self.on_team(p, m.get("team"))
        elif k == "say":
            text = re.sub(r"[\x00-\x1f]", "", str(m.get("x") or "")).strip()[:120]
            if text:
                for q in self.players.values():
                    if not m.get("team") or q.team == p.team:
                        self.send(q, {"t": "say", "n": p.nick, "team": p.team, "x": text, "tm": int(bool(m.get("team")))})

    def on_state(self, p: Player, m: dict, now: float) -> None:
        try:
            x, y, z = (float(v) for v in m["p"])
            yaw, pitch = float(m.get("a", [0, 0])[0]), float(m.get("a", [0, 0])[1])
        except (KeyError, TypeError, ValueError):
            return
        p.yaw, p.pitch = yaw % (2 * math.pi), max(-1.5, min(1.5, pitch))
        p.crouch = bool(m.get("c"))
        if not p.alive or self.phase == "freeze" or self.phase == "starting":
            return
        dt = max(0.02, now - p.last_state)
        p.last_state = now
        moved = math.hypot(x - p.pos[0], z - p.pos[2])
        if moved > 8.5 * dt + 0.4 or self.map.ground(x, z) > y + 0.3 or y > self.map.ground(x, z) + 4 or not (0 < x < self.map.w and 0 < z < self.map.h):
            self.send(p, {"t": "pos", "p": p.pos, "yaw": p.yaw})   # too fast or inside a wall: back to the last good place
            return
        if p.planting and moved > 0.15:
            p.planting = 0.0
        if p.defusing and moved > 0.15:
            p.defusing = 0.0
        p.pos = [x, y, z]

    def on_fire(self, p: Player, m: dict, now: float) -> None:
        name = p.weapons.get(p.slot)
        if not p.alive or not name or name == "he" or self.phase in ("freeze", "starting") or p.reload_until:
            return
        w = WEAPONS[name]
        heavy = bool(m.get("hv")) and w.get("type") == "melee"
        if now - p.last_fire < w["rate"] * (1.6 if heavy else 1) * 0.8:
            return
        if w["mag"]:
            if p.ammo[name][0] <= 0:
                return
            p.ammo[name][0] -= 1
        p.last_fire = now
        try:
            o = [float(v) for v in m["o"]]
            d = [float(v) for v in m["d"]]
        except (KeyError, TypeError, ValueError):
            return
        if math.dist(o, (p.pos[0], p.eye, p.pos[2])) > 2.0:          # (a jump or a fall moves the eye quickly)
            o = [p.pos[0], p.eye, p.pos[2]]
        n = math.sqrt(sum(v * v for v in d)) or 1
        d = [v / n for v in d]
        if w.get("type") == "melee":
            self.melee(p, w, name, o, d, heavy)
            for q in self.players.values():
                if q is not p:
                    self.send(q, {"t": "shot", "id": p.id, "w": name, "o": [round(v, 2) for v in o], "e": [], "hv": int(heavy)})
            return
        rays = [d]
        if w.get("pellets"):
            rays = []
            for _ in range(w["pellets"]):
                v = [d[i] + random.uniform(-w["cone"], w["cone"]) for i in range(3)]
                nn = math.sqrt(sum(x * x for x in v)) or 1
                rays.append([x / nn for x in v])
        ends = []
        for ray in rays:
            far = self.map.wall_dist(o, ray, w["range"])
            best = None
            for q in self.players.values():
                if q is p or not q.alive or q.team == p.team:
                    continue
                for part, lo, hi in q.boxes():
                    t = ray_box(o, ray, lo, hi)
                    if t is not None and t < far and (best is None or t < best[0]):
                        best = (t, q, part)
            if best:
                t, q, part = best
                mult = {"head": 4.0, "body": 1.0, "legs": 0.75}[part]
                self.damage(p, q, w["dmg"] * mult * falloff(w, t), name, part == "head")
                far = t
            ends.append([round(o[i] + ray[i] * far, 2) for i in range(3)])
        for q in self.players.values():
            if q is not p:
                self.send(q, {"t": "shot", "id": p.id, "w": name, "o": [round(v, 2) for v in o], "e": ends[:3]})

    def melee(self, p: Player, w: dict, name: str, o, d, heavy: bool) -> None:
        """A cut: the nearest enemy in the arc in front, within reach and in sight; a heavy cut reaches further."""
        reach, arc = w["range"] * (1.15 if heavy else 1), w.get("arc", 0.8) * (1.25 if heavy else 1)
        yaw = math.atan2(d[0], -d[2])
        best = None
        for q in self.players.values():
            if q is p or not q.alive or q.team == p.team:
                continue
            dx, dz = q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]
            dist = math.hypot(dx, dz)
            if dist > reach + 0.3 or abs(q.pos[1] - p.pos[1]) > 1.4:
                continue
            ang = (math.atan2(dx, -dz) - yaw + math.pi) % (2 * math.pi) - math.pi
            if abs(ang) > arc and dist > 0.6:
                continue
            c = (q.pos[0], q.pos[1] + 1.1, q.pos[2])
            v = [c[i] - o[i] for i in range(3)]
            vn = math.sqrt(sum(x * x for x in v)) or 1
            if self.map.wall_dist(o, [x / vn for x in v], vn) < vn - 0.3:
                continue
            if best is None or dist < best[0]:
                best = (dist, q)
        if best:
            q = best[1]
            back = abs((q.yaw - yaw + math.pi) % (2 * math.pi) - math.pi) < 0.9      # from behind: double
            self.damage(p, q, w["dmg"] * (w.get("heavy", 2.0) if heavy else 1.0) * (2.0 if back else 1.0), name, False)

    # ---- weapons on the ground ----
    def drop_item(self, name: str, pos, ammo=None, now: float | None = None, vel=None, by: int = 0) -> int:
        now = now or time.monotonic()
        i = self.next_item
        self.next_item += 1
        x, z = pos[0], pos[2]
        if vel:                                                    # thrown a little forward (not into a wall)
            nx, nz = x + vel[0], z + vel[1]
            if self.map.ground(nx, nz) <= pos[1] + 0.3:
                x, z = nx, nz
        self.items[i] = {"w": name, "pos": [x, self.map.ground(x, z), z], "am": list(ammo) if ammo else None, "until": now + ITEM_TIME, "by": by, "at": now}
        return i

    def take_out(self, p: Player, slot: int):
        """Take the weapon out of a slot: (name, ammo)."""
        name = p.weapons.pop(slot, None)
        am = p.ammo.pop(name, None) if name else None
        if p.slot == slot or p.slot not in p.weapons:
            p.slot = next((s for s in (1, 2, 3, 4) if s in p.weapons), 3)
            p.reload_until = 0.0
        return name, am

    def on_drop(self, p: Player, now: float) -> None:
        name = p.weapons.get(p.slot)
        if not p.alive or not name or name in STARTERS or name == "he":
            return
        name, am = self.take_out(p, p.slot)
        self.drop_item(name, p.pos, am, now, (math.sin(p.yaw) * 1.1, -math.cos(p.yaw) * 1.1), by=p.id)

    def drop_on_death(self, p: Player) -> None:
        """The main weapon falls where you fell (or the pistol you bought)."""
        for slot in (1, 2):
            name = p.weapons.get(slot)
            if name and name not in STARTERS and not (slot == 2 and name == "pistol" and 1 in p.weapons):
                self.drop_item(name, p.pos, p.ammo.get(name))
                if slot == 1:
                    break

    def take_item(self, p: Player, iid: int) -> None:
        it = self.items.pop(iid)
        w = WEAPONS[it["w"]]
        if w["slot"] in p.weapons:                                # a swap: the old one falls
            old, am = self.take_out(p, w["slot"])
            if old:
                self.drop_item(old, p.pos, am)
        p.weapons[w["slot"]] = it["w"]
        p.ammo[it["w"]] = list(it["am"]) if it["am"] else [w["mag"], w["res"]]
        self.send(p, {"t": "picked", "w": it["w"]})

    def on_pick(self, p: Player, iid, now: float) -> None:
        try:
            iid = int(iid)
        except (TypeError, ValueError):
            return
        it = self.items.get(iid)
        if not p.alive or not it or math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) > PICK_RANGE + 0.5:
            return
        self.take_item(p, iid)
        p.slot, p.reload_until = WEAPONS[it["w"]]["slot"], 0.0

    def items_tick(self, now: float) -> None:
        """Walking over a weapon picks it up when its slot is free; old ones vanish."""
        for iid, it in list(self.items.items()):
            if now >= it["until"]:
                del self.items[iid]
                continue
            for p in self.players.values():
                if it.get("by") == p.id and now - it.get("at", 0) < 3:
                    continue                                       # not straight back into the hand that dropped it
                if p.alive and WEAPONS[it["w"]]["slot"] not in p.weapons and math.dist((p.pos[0], p.pos[2]), (it["pos"][0], it["pos"][2])) < 1.0:
                    self.take_item(p, iid)
                    break

    def buy_ok(self, p: Player, now: float) -> bool:
        z = self.map.zone(p.pos[0], p.pos[2])
        in_zone = (z == "t" and p.team == "t") or (z == "c" and p.team == "ct")
        window = self.phase in ("warmup", "freeze") or (self.phase == "live" and now - self.round_start < BUY_WINDOW)
        return p.alive and in_zone and window

    def on_buy(self, p: Player, item: str, now: float) -> None:
        if not self.buy_ok(p, now):
            return self.send(p, {"t": "msg", "k": "no_buy"})
        price = WEAPONS[item]["price"] if item in WEAPONS else GEAR.get(item)
        if price is None or item == "knife" or p.money < price:
            return self.send(p, {"t": "msg", "k": "no_money"})
        if item == "kit" and (p.team != "ct" or p.kit):
            return
        if item == "armor" and p.armor >= 100:
            return
        if item == "helmet" and p.armor >= 100 and p.helmet:
            return
        if item == "he" and 4 in p.weapons:
            return
        if item == "ammo" and all(a[1] >= WEAPONS[n]["res"] for n, a in p.ammo.items()):
            return
        p.money -= price
        if item in WEAPONS:
            had = p.weapons.get(WEAPONS[item]["slot"])
            if had and had != item and had not in STARTERS and item != "he":
                self.drop_item(had, p.pos, p.ammo.pop(had, None), now)
            p.give(item)
            p.slot = WEAPONS[item]["slot"] if item != "he" else p.slot
        elif item == "armor":
            p.armor = 100
        elif item == "helmet":
            p.armor, p.helmet = 100, True
        elif item == "kit":
            p.kit = True
        elif item == "ammo":                                    # a full reserve for every weapon you carry
            for n, a in p.ammo.items():
                a[1] = WEAPONS[n]["res"]

    def on_nade(self, p: Player, m: dict, now: float) -> None:
        if not p.alive or 4 not in p.weapons or self.phase in ("freeze", "starting"):
            return
        try:
            v = [float(x) for x in m["v"]]
        except (KeyError, TypeError, ValueError):
            return
        n = math.sqrt(sum(x * x for x in v)) or 1
        speed = min(n, 17.0)
        del p.weapons[4]
        p.ammo.pop("he", None)
        if p.slot == 4:
            p.slot = 1 if 1 in p.weapons else 2
        self.nades.append({"p": [p.pos[0], p.eye, p.pos[2]], "v": [x / n * speed for x in v], "at": now + 1.8, "by": p.id})

    def on_team(self, p: Player, team) -> None:
        if team not in ("t", "ct") or team == p.team:
            return
        n = sum(1 for x in self.players.values() if x.team == team)
        mine = sum(1 for x in self.players.values() if x.team == p.team)
        if n >= mine or (p.alive and self.phase not in ("warmup",)):
            return self.send(p, {"t": "msg", "k": "no_team"})
        p.team = team
        if p.bomb:
            self.drop_bomb(p)
        p.alive = False
        p.dead_at = time.monotonic()
        p.reset_kit()

    # ---- snapshots ----
    def snapshot(self, now: float) -> None:
        tl = max(0.0, self.phase_end - now) if self.phase != "planted" else max(0.0, BOMB_TIME - (now - self.bomb["planted_at"]))
        b = self.bomb
        bomb = {"st": b["st"], "p": [round(v, 2) for v in b["pos"]] if b["pos"] else None}
        nades = [[round(v, 2) for v in g["p"]] for g in self.nades]
        base = [[q.id, q.team, int(q.alive), round(q.pos[0], 2), round(q.pos[1], 2), round(q.pos[2], 2), round(q.yaw, 3), round(q.pitch, 3),
                 int(q.crouch), q.weapons.get(q.slot, ""), q.nick, q.skin, "", int(now - q.hurt_at < 0.3)] for q in self.players.values()]
        items = [[i, it["w"], round(it["pos"][0], 2), round(it["pos"][1], 2), round(it["pos"][2], 2)] for i, it in self.items.items()]
        for p in list(self.players.values()):
            name = p.weapons.get(p.slot, "")
            plant = (now - p.planting) / PLANT_TIME if p.planting else (now - p.defusing) / (DEFUSE_KIT if p.kit else DEFUSE_TIME) if p.defusing else 0
            me = {"id": p.id, "team": p.team, "alive": int(p.alive), "hp": p.hp, "ar": p.armor, "hm": int(p.helmet), "kit": int(p.kit), "$": p.money,
                  "w": {str(s): n for s, n in p.weapons.items()}, "slot": p.slot, "am": p.ammo.get(name, [0, 0]), "rl": round(max(0.0, p.reload_until - now), 2),
                  "bomb": int(p.bomb), "pl": round(min(1.0, plant), 2), "zone": self.map.zone(p.pos[0], p.pos[2])}
            table = [[q.id, q.kills, q.deaths, q.money if q.team == p.team else -1, q.hp if q.team == p.team else -1] for q in self.players.values()]
            self.send(p, {"t": "s", "ph": self.phase, "tl": round(tl, 1), "sc": self.score, "rd": self.round,
                          "buy": int(self.phase in ("warmup", "freeze") or (self.phase == "live" and now - self.round_start < BUY_WINDOW)),
                          "b": bomb, "n": nades, "ps": base, "me": me, "tb": table, "gi": items})


class Blockpost:
    """The WebSocket of the game: who may come in, then messages in and snapshots out. One room per mode and map
    (a match on Sands, survival on Depot...), made when somebody comes and kept while somebody plays."""

    def __init__(self, db, auth, can_use, games):
        self.db, self.auth, self.can_use, self.games = db, auth, can_use, games
        self.rooms: dict[tuple, Room] = {}
        # set by the launcher when the game runs as its own project: async (ws, user, player) -> handled,
        # async (request) -> response or None. While the game process is down the rooms run here instead.
        self.remote = None
        self.remote_http = None

    @property
    def room(self) -> Room:                                   # the classic match on Sands
        return self.get_room("pvp", "sands")

    def get_room(self, mode: str, key: str) -> Room:
        k = (mode, key)
        if k not in self.rooms:
            if mode == "pve":
                from .blockpost_pve import Profiles, Survival
                self.rooms[k] = Survival(self._record_wave, MAPS[key], self._stat, Profiles(self.db) if self.db else None)
            else:
                self.rooms[k] = Room(self._record, MAPS[key])
        return self.rooms[k]

    def routes(self, guard=None) -> list:
        out = [WebSocketRoute("/api/blockpost/ws", self.ws)]
        if guard:
            out.append(Route("/api/blockpost/rooms", guard(self.list_rooms)))
        return out

    async def list_rooms(self, request) -> JSONResponse:
        """Who plays where (for the lobby): players in each room, the wave of a survival run."""
        if self.remote_http:
            resp = await self.remote_http(request)
            if resp is not None:
                return resp
        out = []
        for mode in ("pvp", "pve"):
            for key in (PVE_MAPS if mode == "pve" else PVP_MAPS):
                r = self.rooms.get((mode, key))
                out.append({"mode": mode, "map": key, "players": len(r.players) if r else 0, "max": MAX_PLAYERS,
                            "nicks": [q.nick for q in r.players.values()][:10] if r else [],
                            "wave": getattr(r, "wave", 0) if r and mode == "pve" else 0, "score": r.score if r and mode == "pvp" else None})
        return JSONResponse({"rooms": out})

    def _record_wave(self, uid: int, wave: int, won: bool) -> None:
        try:
            self.games.record(uid, "blockpost", "survival", wave, wave)
        except Exception:  # noqa: BLE001
            pass

    def _stat(self, uid: int, board: str, value: float, add: bool) -> None:
        try:
            self.games.record(uid, "blockpost", board, value, int(value) if not add else 1, add=add)
        except Exception:  # noqa: BLE001
            pass

    def _record(self, uid: int, kills: int, won: bool) -> None:
        try:
            self.games.record(uid, "blockpost", "kills", kills, 1)
            if won:
                self.games.record(uid, "blockpost", "wins", 1, 1, add=True)
        except Exception:  # noqa: BLE001
            pass

    async def ws(self, ws: WebSocket) -> None:
        user = self.auth.current_user(ws.scope)
        if not user or not origin_ok(ws) or user.get("_audit_by"):
            await ws.close(code=4403)                    # before accepting: the browser only sees a refused connection
            return
        uid = user["tg_id"]
        player = self.games.player(uid)
        if self.remote and player and self.can_use(uid, user) and await self.remote(ws, user, player):
            return
        await ws.accept()
        if not self.can_use(uid, user) or not player:
            await ws.close(code=4404 if player else 4402)
            return
        mode = "pve" if ws.query_params.get("mode") == "pve" else "pvp"
        key = ws.query_params.get("map") or ""
        key = key if key in (PVE_MAPS if mode == "pve" else PVP_MAPS) else ("yard" if mode == "pve" else "sands")
        room = self.get_room(mode, key)
        if any(q.uid == uid for r in self.rooms.values() for q in r.players.values()):
            await ws.send_text(json.dumps({"t": "full", "why": "twice"}))      # one game at a time
            await ws.close()
            return
        p = room.join(ws, uid, player["nick"])
        if p:
            p.skin = ws.query_params.get("skin") if ws.query_params.get("skin") in SKINS else "classic"
        if not p:
            await ws.send_text(json.dumps({"t": "full"}))
            await ws.close()
            return
        if mode == "pve":
            from . import pve_data
            wpn, gear, extra = pve_data.W, {k: v["price"] for k, v in pve_data.GEAR.items()}, {"speed": pve_data.SPEED, "perks": pve_data.PERKS, "wskins": pve_data.WSKINS, "pmax": pve_data.PERK_MAX, "mods": pve_data.MODS, "mmods": pve_data.MELEE_MODS, "clv": pve_data.CLASS_LVL, "rar": pve_data.RARITIES, "rdmg": pve_data.RARITY_DMG, "up": pve_data.UPGRADE_PRICE, "upmin": pve_data.UPGRADE_MIN}
        else:
            wpn, gear, extra = WEAPONS, GEAR, {}
        await ws.send_text(json.dumps({"t": "hello", "id": p.id, "map": room.map.rows, "mapkey": key, "props": room.map.props, "atmo": room.map.atmo, "pal": room.map.pal, "mode": mode, "unit": UNIT, "weapons": wpn, "gear": gear, "pve": extra,
                                       "rules": {"freeze": FREEZE, "round": ROUND, "bomb": BOMB_TIME, "win": WIN_ROUNDS}}))

        async def writer():
            while True:
                await ws.send_text(await p.queue.get())
        out = asyncio.create_task(writer())
        budget, window = 0, time.monotonic()
        try:
            while True:
                raw = await ws.receive_text()
                now = time.monotonic()
                if now - window > 1:
                    budget, window = 0, now
                budget += 1
                if budget > 80 or len(raw) > 2000:               # a flood: drop the rest of this second
                    continue
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(m, dict):
                    room.on_message(p, m)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            out.cancel()
            room.leave(p)
