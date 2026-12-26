"""Yan2Mp — YanOS's own online action RPG.

Stage 1: the world, smooth moving, other players, saves. Stage 2: fights like a slasher — combos, a dash that can not
be hit, two skills, monsters that see you, chase, warn before they strike, get knocked back, die and come back.
Stage 3: the village is a safe hub with a portal; a rift is a run of its own (a "room": only its players and monsters
see each other) in one of the regions — three waves, then an elite boss, then back to the hub. Friends join through
the same portal.
Stage 4: growing — experience and levels (more health and damage), gold, loot (seven weapons and six armours, each
common / rare / epic / legendary) that only the one who earned it sees and picks up, potions, daily tasks, a bag.
Stage 5: a story of its own — the people of the village talk, and a chain of tasks leads from the priestess to the king
far away (the words are in the client; which step one is on, and what counts, is the server's).

Runs as its own project (projects/yan2mp); the core lets people in after the YanOS login and signs who they are.
The world is BrowserQuest's map (content CC-BY-SA 3.0, see projects/yan2mp/static/assets/CREDITS.txt); all the code
here is Yan2Mp's own.

Movement is the player's own: the client moves and reports where it is ~12 times a second; the server checks the speed
(more during a dash) and the walls and corrects a report that can not be true. Fights are the server's: the client says
"swing that way", the server finds what was hit, how hard, and tells everyone near. Monsters live on the server and
everyone near is told only what changed (10 times a second). Positions are pixels of the 16-px tile map; a position is
the middle of the feet.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import random
import re
import time
from pathlib import Path

log = logging.getLogger("yanos.yan2mp")

TILE = 16
SPEED = 96.0                   # px a second (6 tiles)
TICK = 0.1
VIEW = 34 * TILE               # what a player is told about, around them (px, each way)
SAVE_EVERY = 60
MAX_PLAYERS = 60
ARMORS = ("clotharmor", "leatherarmor", "mailarmor", "platearmor", "redarmor", "goldenarmor")
WEAPONS = ("sword1", "sword2", "axe", "morningstar", "bluesword", "redsword", "goldensword")
WEAPON_DMG = {"sword1": 12, "sword2": 16, "axe": 20, "morningstar": 24, "bluesword": 30, "redsword": 36, "goldensword": 44}
ARMOR_DEF = {"clotharmor": 0, "leatherarmor": 2, "mailarmor": 4, "platearmor": 6, "redarmor": 8, "goldenarmor": 11}
PLAYER_HP = 100
# player moves: (cooldown s, reach px, half-angle degrees, damage ×, knockback px)
SWING = (0.26, 24, 65, 1.0, 9)
COMBO_LAST = 1.6               # the third hit of a combo
COMBO_GAP = 0.8                # a pause longer than this starts the combo again
DASH = (1.0, 0.2, 3.4)         # cooldown, duration, speed ×; no hits land during it
SKILLS = {
    "whirl": (6.0, 30, 180, 1.5, 14),     # all around
    "power": (5.0, 30, 50, 2.6, 26),      # one heavy blow ahead
}
CRIT = (0.15, 1.8)
REGEN = (6.0, 3.0)             # hp a second, after this many seconds without a hit
RESPAWN_PLAYER = 3.0
# monsters: hp, damage, walk speed, chase speed, sees (px), reach (px), wind-up s, rest after a strike s, comes back s
MOBS = {
    "rat": (30, 2, 30, 54, 48, 16, 0.5, 1.2, 15), "crab": (40, 3, 22, 46, 48, 16, 0.55, 1.2, 18),
    "bat": (36, 5, 40, 66, 72, 18, 0.45, 1.0, 18), "goblin": (60, 7, 34, 62, 72, 18, 0.5, 1.0, 22),
    "skeleton": (80, 10, 28, 56, 80, 20, 0.5, 1.0, 24), "skeleton2": (110, 12, 30, 60, 88, 20, 0.5, 1.0, 26),
    "snake": (70, 9, 26, 60, 72, 18, 0.4, 1.0, 22), "ogre": (180, 16, 22, 46, 88, 24, 0.7, 1.3, 30),
    "spectre": (130, 12, 36, 66, 96, 20, 0.45, 0.9, 28), "eye": (150, 14, 24, 50, 96, 22, 0.55, 1.1, 30),
    "deathknight": (260, 20, 28, 58, 96, 24, 0.6, 1.1, 40), "boss": (1500, 35, 20, 44, 120, 30, 0.8, 1.4, 120),
    "wizard": (120, 14, 26, 52, 96, 22, 0.55, 1.1, 30),
}
LEASH = 12 * TILE              # how far from home a monster follows
WORLD = "world"                # the shared open world; a rift is a room of its own
# rifts: region (tiles x, y, w, h), monsters, boss, level shown in the menu
RIFTS = {
    "forest": {"region": (4, 145, 81, 36), "mobs": ("goblin", "skeleton", "snake"), "boss": "ogre", "lvl": 1},
    "beach": {"region": (2, 265, 84, 37), "mobs": ("crab", "snake", "bat"), "boss": "skeleton2", "lvl": 2},
    "cave": {"region": (112, 193, 58, 50), "mobs": ("bat", "eye", "spectre"), "boss": "deathknight", "lvl": 3},
    "lava": {"region": (1, 1, 113, 60), "mobs": ("ogre", "spectre", "deathknight"), "boss": "boss", "lvl": 4},
}
WAVES = 3
# --- growing ---
MAX_LEVEL = 30
TIER = {"rat": 0, "crab": 0, "bat": 1, "goblin": 1, "snake": 2, "skeleton": 2, "skeleton2": 3, "spectre": 3, "eye": 3,
        "wizard": 3, "ogre": 4, "deathknight": 5, "boss": 6}
MOB_XP = {"rat": 4, "crab": 5, "bat": 7, "goblin": 9, "snake": 10, "skeleton": 12, "skeleton2": 16, "spectre": 18, "eye": 20,
          "wizard": 20, "ogre": 26, "deathknight": 40, "boss": 300}
RARITY = (("common", 60, 0.0, 1), ("rare", 28, 0.15, 2), ("epic", 10, 0.35, 4), ("legendary", 2, 0.6, 8))   # name, weight, bonus, price ×
BAG = 24
POTION_MAX, POTION_HEAL, POTION_CD = 5, 0.35, 8.0
LOOT_TTL = 60.0
DAILY = (("kills", 40, 60, 120), ("rifts", 2, 80, 200), ("bosses", 1, 100, 250), ("elites", 3, 70, 150))   # kind, need, gold, xp


# the story: each step is done by talking to someone, by defeating monsters, or by closing a rift
STORY = (
    {"talk": "priest"},
    {"talk": "guard"},
    {"kill": "goblin", "n": 8, "by": "guard", "gold": 60, "xp": 80},
    {"talk": "villagegirl"},
    {"rift": "forest", "by": "villagegirl", "gold": 100, "xp": 150},
    {"talk": "sorcerer"},
    {"kill": "crab", "n": 10, "by": "sorcerer", "gold": 80, "xp": 120},
    {"rift": "beach", "by": "sorcerer", "gold": 140, "xp": 220},
    {"talk": "priest"},
    {"rift": "cave", "by": "priest", "gold": 200, "xp": 320},
    {"talk": "king", "gold": 300, "xp": 400, "item": ("redsword", "legendary")},
    {"rift": "lava", "by": "king", "gold": 500, "xp": 800},
)
TALK_REACH = 34


def need_xp(level: int) -> int:
    return round(30 * level ** 1.6)


def item_kind(base: str) -> str:
    return "weapon" if base in WEAPONS else "armor"


def item_power(it: dict) -> float:
    bonus = next(r[2] for r in RARITY if r[0] == it["r"])
    return (WEAPON_DMG.get(it["b"], 0) if item_kind(it["b"]) == "weapon" else ARMOR_DEF.get(it["b"], 0)) * (1 + bonus)


def item_price(it: dict) -> int:
    tier = (WEAPONS.index(it["b"]) if it["b"] in WEAPONS else ARMORS.index(it["b"])) + 1
    return 5 * tier * tier * next(r[3] for r in RARITY if r[0] == it["r"])
RIFT_LIMIT = 600               # seconds a rift may take
RIFT_SIZE = 4                  # players in one rift
SCHEMA = """
CREATE TABLE IF NOT EXISTS y2_players (uid INTEGER PRIMARY KEY, x REAL, y REAL, armor TEXT, weapon TEXT,
    data TEXT NOT NULL DEFAULT '{}', updated INTEGER NOT NULL DEFAULT 0);
"""


class World:
    """The map as the server needs it: walls, doors, where people start, where monsters live."""

    def __init__(self, data: dict):
        self.w, self.h = data["w"], data["h"]
        self.blocked = bytes(1 if c == "1" else 0 for c in data["blocked"])
        self.doors = {(d["x"], d["y"]): d for d in data["doors"]}
        self.spawns = data["spawns"]
        self.roam = data.get("roam", [])
        self.statics = data.get("statics", [])
        # the hub: no monsters live in the village, none follow anyone into it
        self.safe = [(m["x"], m["y"], m["w"], m["h"]) for m in data.get("music", []) if m.get("id") == "village"]

    @classmethod
    def load(cls, path: Path) -> "World":
        return cls(json.loads(Path(path).read_text()))

    def wall(self, tx: int, ty: int) -> bool:
        return not (0 <= tx < self.w and 0 <= ty < self.h) or self.blocked[ty * self.w + tx] == 1

    def wall_at(self, x: float, y: float) -> bool:
        return self.wall(int(x // TILE), int(y // TILE))

    def free_tile(self, x: int, y: int, w: int, h: int, rnd: random.Random) -> tuple[int, int] | None:
        for _ in range(40):
            tx, ty = x + rnd.randrange(max(1, w)), y + rnd.randrange(max(1, h))
            if not self.wall(tx, ty):
                return tx, ty
        return None

    def spawn_point(self, rnd: random.Random) -> tuple[float, float]:
        for s in rnd.sample(self.spawns, len(self.spawns)):
            t = self.free_tile(s["x"], s["y"], s["w"], s["h"], rnd)
            if t:
                return t[0] * TILE + 8, t[1] * TILE + 8
        return self.w * TILE / 2, self.h * TILE / 2

    def in_safe(self, x: float, y: float) -> bool:
        tx, ty = x / TILE, y / TILE
        return any(sx <= tx < sx + sw and sy <= ty < sy + sh for sx, sy, sw, sh in self.safe)

    def reach(self, tx: int, ty: int, radius: int) -> dict[tuple[int, int], int]:
        """Tiles one can walk to from (tx, ty) within `radius` steps, with the number of steps."""
        if self.wall(tx, ty):
            return {}
        seen, edge = {(tx, ty): 0}, [(tx, ty)]
        while edge:
            nxt = []
            for x, y in edge:
                d = seen[(x, y)] + 1
                if d > radius:
                    continue
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if (nx, ny) not in seen and not self.wall(nx, ny):
                        seen[(nx, ny)] = d
                        nxt.append((nx, ny))
            edge = nxt
        return seen

    def slide(self, x: float, y: float, nx: float, ny: float) -> tuple[float, float]:
        """Where a move from (x, y) towards (nx, ny) ends with walls: along them when it can."""
        if not self.wall_at(nx, ny):
            return nx, ny
        if not self.wall_at(nx, y):
            return nx, y
        if not self.wall_at(x, ny):
            return x, ny
        return x, y


class Entity:
    __slots__ = ("id", "kind", "x", "y", "d", "a", "ver", "name", "armor", "weapon", "home", "tx", "ty", "rest", "speed", "npc",
                 "hp", "mx", "target", "until", "cool", "aim", "back_at", "spawn", "hit_by", "room", "elite", "mult")

    def __init__(self, eid: str, kind: str, x: float, y: float):
        self.id, self.kind, self.x, self.y = eid, kind, x, y
        self.d, self.a, self.ver = "down", "idle", 0
        self.name = self.armor = self.weapon = ""
        self.home: tuple[int, int, int, int] | None = None
        self.tx = self.ty = None
        self.rest, self.speed, self.npc = 0.0, 30.0, False
        self.hp = self.mx = 0
        self.target: str | None = None          # who a monster is after
        self.until = 0.0                        # end of a wind-up (monster) / of being dead
        self.cool = 0.0                         # a monster's next strike
        self.aim = (0.0, 1.0)
        self.back_at = 0.0
        self.spawn = (x, y)
        self.hit_by: str | None = None
        self.room = WORLD
        self.elite = False
        self.mult = 1.0                         # a monster's damage ×

    def hp_pct(self) -> int:
        return max(0, min(100, round(100 * self.hp / self.mx))) if self.mx else 100

    def full(self) -> dict:
        out = {"id": self.id, "k": self.kind, "x": round(self.x), "y": round(self.y), "d": self.d, "a": self.a, "hp": self.hp_pct()}
        if self.kind == "player":
            out.update(name=self.name, ar=self.armor, wp=self.weapon)
        if self.npc:
            out["npc"] = 1
        if self.elite:
            out["el"] = 1
        return out

    def short(self) -> list:
        return [self.id, round(self.x), round(self.y), self.d, self.a, self.hp_pct()]


class Player:
    def __init__(self, game: "Yan2Mp", uid: int, ent: Entity, send):
        self.game, self.uid, self.ent, self._send = game, uid, ent, send
        self.sent: dict[str, int] = {}          # entity id -> version this player has
        now = time.monotonic()
        self.last_move = now
        self.last_chat = 0.0
        self.dirty = False
        self.closed = False
        self.next_swing = 0.0
        self.combo, self.last_swing = 0, 0.0
        self.next_dash, self.dash_until = 0.0, 0.0
        self.next_skill: dict[str, float] = {}
        self.last_hurt = 0.0
        self.dead_until = 0.0
        # growing (kept in the database's data column)
        self.level, self.xp, self.gold, self.potions = 1, 0, 0, 2
        self.bag: list[dict] = []               # {"id", "b": sprite base, "r": rarity}
        self.eq = {"weapon": "", "armor": ""}   # item ids
        self.daily: dict = {}
        self.next_potion = 0.0
        self.loot: dict[str, dict] = {}         # on the ground, only for this player: id -> {x, y, item | potion | gold, until}
        self.kills = 0
        self.story = {"step": 0, "have": 0}

    def item(self, iid: str) -> dict | None:
        return next((i for i in self.bag if i["id"] == iid), None)

    def equipped(self, kind: str) -> dict | None:
        return self.item(self.eq.get(kind, ""))

    def dmg_base(self) -> float:
        w = self.equipped("weapon")
        return (item_power(w) if w else 10) * (1 + 0.04 * (self.level - 1))

    def defense(self) -> float:
        a = self.equipped("armor")
        return item_power(a) if a else 0

    def max_hp(self) -> int:
        return PLAYER_HP + 10 * (self.level - 1) + round(self.defense() * 5)

    def data(self) -> dict:
        return {"lv": self.level, "xp": self.xp, "gold": self.gold, "pot": self.potions, "bag": self.bag, "eq": self.eq,
                "daily": self.daily, "kills": self.kills, "story": self.story}

    def stats(self) -> dict:
        return {"t": "stats", "lv": self.level, "xp": self.xp, "need": need_xp(self.level), "gold": self.gold, "pot": self.potions,
                "bag": self.bag, "eq": self.eq, "daily": self.daily, "dmg": round(self.dmg_base()), "def": round(self.defense(), 1),
                "mx": self.max_hp(), "max": MAX_LEVEL, "story": self.story_view()}

    def story_view(self) -> dict:
        step = self.story["step"]
        if step >= len(STORY):
            return {"step": step, "end": 1}
        st = STORY[step]
        return {"step": step, "have": self.story["have"], **{k: v for k, v in st.items() if k in ("talk", "kill", "n", "rift", "by")}}

    async def send(self, msg: dict) -> None:
        if self.closed:
            return
        try:
            await self._send(json.dumps(msg, separators=(",", ":"), ensure_ascii=False))
        except Exception:  # noqa: BLE001 — gone; the reader loop ends the session
            self.closed = True


def facing(dx: float, dy: float, old: str) -> str:
    if abs(dx) < 0.01 and abs(dy) < 0.01:
        return old
    if abs(dx) >= abs(dy):
        return "right" if dx > 0 else "left"
    return "down" if dy > 0 else "up"


def clean_text(s: str, n: int = 120) -> str:
    return re.sub(r"[\x00-\x1f\x7f]", "", str(s or "")).strip()[:n]


def unit(ax, ay, d: str) -> tuple[float, float]:
    try:
        ax, ay = float(ax), float(ay)
    except (TypeError, ValueError):
        ax = ay = 0.0
    n = math.hypot(ax, ay)
    if not math.isfinite(n) or n < 1e-3:
        return {"up": (0.0, -1.0), "down": (0.0, 1.0), "left": (-1.0, 0.0), "right": (1.0, 0.0)}.get(d, (0.0, 1.0))
    return ax / n, ay / n


class Rift:
    """One run: its players, its monsters, where it is in its waves."""

    def __init__(self, rid: str, kind: str, start: tuple[float, float], now: float):
        self.id, self.kind, self.start = rid, kind, start
        self.players: set[str] = set()
        self.mobs: set[str] = set()
        self.wave, self.state, self.next_at = 0, "start", now + 3.0
        self.started, self.kills, self.boss = now, 0, None
        self.host = ""

    def info(self) -> dict:
        return {"id": self.id, "kind": self.kind, "n": len(self.players), "wave": self.wave, "state": self.state, "host": self.host}


class Yan2Mp:
    def __init__(self, world: World, db, seed: int | None = None, crowd: int = 2):
        self.world, self.db = world, db
        self.rnd = random.Random(seed)
        self.crowd = crowd                     # more monsters than BrowserQuest had: a slasher wants crowds
        self.entities: dict[str, Entity] = {}
        self.players: dict[str, Player] = {}     # entity id -> player
        self._n = 0
        self._loop: asyncio.Task | None = None
        self._fx: list[tuple[str, float, float, dict]] = []    # (room, x, y, event) to tell the players near, at the next flush
        self.rifts: dict[str, Rift] = {}
        db._q(SCHEMA)
        self.portal = self._place_portal()
        self._populate()

    def _id(self, prefix: str) -> str:
        self._n += 1
        return f"{prefix}{self._n}"

    def _place_portal(self) -> tuple[float, float]:
        """The rift portal stands in the village, next to where people start, on a tile one can walk around."""
        s = self.world.spawns[0] if self.world.spawns else {"x": self.world.w // 2, "y": self.world.h // 2, "w": 1, "h": 1}
        cx, cy = s["x"] + s["w"] // 2, s["y"] + s["h"] // 2
        for r in range(3, 12):
            for dx, dy in ((r, 0), (-r, 0), (0, r), (0, -r), (r, r), (-r, r), (r, -r), (-r, -r)):
                tx, ty = cx + dx, cy + dy
                if all(not self.world.wall(tx + a, ty + b) for a in (-1, 0, 1) for b in (-1, 0, 1)):
                    return tx * TILE + 8, ty * TILE + 8
        return cx * TILE + 8, cy * TILE + 8

    def _populate(self) -> None:
        w = self.world
        for area in w.roam:
            if w.in_safe((area["x"] + area["w"] / 2) * TILE, (area["y"] + area["h"] / 2) * TILE):
                continue                                           # the hub stays peaceful
            for _ in range(area["n"] * self.crowd):
                t = w.free_tile(area["x"], area["y"], area["w"], area["h"], self.rnd)
                if t:
                    self._mob(area["k"], t, (area["x"], area["y"], area["w"], area["h"]))
        for s in w.statics:
            if s["npc"]:
                e = Entity(self._id("n"), s["k"], s["x"] * TILE + 8, s["y"] * TILE + 8)
                e.npc = True
                self.entities[e.id] = e
            elif not w.in_safe(s["x"] * TILE + 8, s["y"] * TILE + 8):
                self._mob(s["k"], (s["x"], s["y"]), (s["x"] - 2, s["y"] - 2, 5, 5))

    def _mob(self, kind: str, t: tuple[int, int], home: tuple[int, int, int, int], room: str = WORLD) -> Entity:
        e = Entity(self._id("m"), kind, t[0] * TILE + 8, t[1] * TILE + 8)
        stats = MOBS.get(kind, MOBS["rat"])
        e.home, e.speed, e.room = home, float(stats[2]), room
        e.hp = e.mx = stats[0]
        e.rest = self.rnd.uniform(0, 6)
        self.entities[e.id] = e
        return e

    def fx(self, x: float, y: float, event: dict, room: str = WORLD) -> None:
        self._fx.append((room, x, y, event))

    # --- the loop ---------------------------------------------------------------------------------------
    def start(self) -> None:
        if not self._loop:
            self._loop = asyncio.get_running_loop().create_task(self._run())

    async def stop(self) -> None:
        if self._loop:
            self._loop.cancel()
            self._loop = None
        for p in list(self.players.values()):
            self._save(p)

    async def _run(self) -> None:
        last_save = time.monotonic()
        while True:
            t0 = time.monotonic()
            try:
                self.step(TICK, t0)
                await self.flush()
                if t0 - last_save > SAVE_EVERY:
                    last_save = t0
                    for p in list(self.players.values()):
                        if p.dirty:
                            self._save(p)
            except Exception:  # noqa: BLE001 — one bad tick must not stop the world
                log.exception("yan2mp tick")
            await asyncio.sleep(max(0.0, TICK - (time.monotonic() - t0)))

    def step(self, dt: float, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        for p in list(self.players.values()):
            self._player_tick(p, now)
        for r in list(self.rifts.values()):
            self._rift_tick(r, now)
        near: dict[str, list[tuple[float, float]]] = {}
        for p in self.players.values():
            near.setdefault(p.ent.room, []).append((p.ent.x, p.ent.y))
        for e in list(self.entities.values()):
            if e.home is None:
                continue
            here = near.get(e.room)
            if not here or not any(abs(e.x - x) < VIEW * 1.5 and abs(e.y - y) < VIEW * 1.5 for x, y in here):
                continue                                         # nobody near: it sleeps (the Pi's CPU)
            if e.a == "dead":
                if now >= e.back_at:
                    if e.room == WORLD:
                        self._respawn_mob(e)
                    else:                                        # a rift's monster does not come back
                        self.entities.pop(e.id, None)
                        r = self.rifts.get(e.room)
                        if r:
                            r.mobs.discard(e.id)
                continue
            if e.target and self._chase(e, dt, now):
                continue
            self._wander(e, dt)

    def _player_tick(self, p: Player, now: float) -> None:
        e = p.ent
        if e.a == "dead":
            if now >= p.dead_until:
                r = self.rifts.get(e.room)
                e.x, e.y = r.start if r else self.world.spawn_point(self.rnd)
                e.mx = p.max_hp()
                e.hp, e.a, e.d = e.mx, "idle", "down"
                e.ver += 1
                p.dirty = True
                self._later(p.send({"t": "pos", "x": round(e.x), "y": round(e.y), "d": e.d, "revive": 1}))
                self._later(p.send({"t": "me", "hp": e.hp, "mx": e.mx}))
            return
        if e.hp < e.mx and now - p.last_hurt > REGEN[1]:
            before = e.hp
            e.hp = min(e.mx, e.hp + REGEN[0] * TICK)
            if int(e.hp) != int(before):
                e.ver += 1
                if int(e.hp) % 5 == 0 or e.hp >= e.mx:
                    self._later(p.send({"t": "me", "hp": round(e.hp), "mx": e.mx}))

    def _later(self, coro) -> None:
        try:
            asyncio.get_running_loop().create_task(coro)
        except RuntimeError:
            coro.close()

    def _wander(self, e: Entity, dt: float) -> None:
        """Stand a while, walk to a free tile of the home area, stand again."""
        if e.tx is None:
            e.rest -= dt
            if e.rest <= 0:
                hx, hy, hw, hh = e.home
                t = self.world.free_tile(hx, hy, hw, hh, self.rnd)
                if t:
                    e.tx, e.ty = t[0] * TILE + 8, t[1] * TILE + 8
                e.rest = self.rnd.uniform(2, 7)
            if e.a != "idle":
                e.a = "idle"
                e.ver += 1
            return
        dx, dy = e.tx - e.x, e.ty - e.y
        dist = math.hypot(dx, dy)
        stepd = e.speed * dt
        nx, ny = (e.tx, e.ty) if dist <= stepd else (e.x + dx / dist * stepd, e.y + dy / dist * stepd)
        if self.world.wall_at(nx, ny):
            e.tx = e.ty = None
            e.a = "idle"
            e.ver += 1
            return
        e.d = facing(nx - e.x, ny - e.y, e.d)
        e.x, e.y, e.a = nx, ny, "walk"
        if dist <= stepd:
            e.tx = e.ty = None
            e.a = "idle"
        e.ver += 1

    def _chase(self, e: Entity, dt: float, now: float) -> bool:
        """After someone: come close, wind up (everyone sees it coming), strike, rest. False: gave up."""
        stats = MOBS.get(e.kind, MOBS["rat"])
        p = self.players.get(e.target)
        hx, hy, hw, hh = e.home
        home_x, home_y = (hx + hw / 2) * TILE, (hy + hh / 2) * TILE
        if e.room != WORLD:                                         # in a rift: always after the nearest one alive
            if not p or p.ent.a == "dead" or p.ent.room != e.room:
                p = self._nearest(e)
                e.target = p.ent.id if p else None
            if not p:
                return True
        elif not p or p.ent.a == "dead" or p.ent.room != e.room or self.world.in_safe(p.ent.x, p.ent.y) \
                or math.hypot(e.x - home_x, e.y - home_y) > LEASH:
            e.target = None
            t = self.world.free_tile(hx, hy, hw, hh, self.rnd)
            if t:
                e.tx, e.ty = t[0] * TILE + 8, t[1] * TILE + 8       # back home
            e.speed = float(stats[2])
            return False
        pe = p.ent
        dx, dy = pe.x - e.x, pe.y - e.y
        dist = math.hypot(dx, dy) or 0.001
        if e.a == "atk":                                           # winding up: it can not be stopped now
            if now >= e.until:
                ax, ay = e.aim
                hit_dx, hit_dy = pe.x - e.x, pe.y - e.y
                inside = math.hypot(hit_dx, hit_dy) <= stats[5] * 1.35 and (hit_dx * ax + hit_dy * ay) > -4
                if inside and now >= p.dash_until:
                    self._hurt(p, round(stats[1] * e.mult), e, now)
                elif inside:
                    self.fx(pe.x, pe.y, {"k": "dodge", "id": pe.id}, e.room)
                e.a, e.cool = "idle", now + stats[7]
                e.ver += 1
            return True
        if dist <= stats[5] and now >= e.cool:
            e.a, e.until, e.aim = "atk", now + stats[6], (dx / dist, dy / dist)
            e.d = facing(dx, dy, e.d)
            e.ver += 1
            self.fx(e.x, e.y, {"k": "wind", "id": e.id, "t": stats[6], "r": stats[5] * (1.4 if e.elite else 1),
                               "ax": round(dx / dist, 2), "ay": round(dy / dist, 2)}, e.room)
            return True
        if dist > stats[5] * 0.8:
            stepd = stats[3] * dt
            nx, ny = self.world.slide(e.x, e.y, e.x + dx / dist * stepd, e.y + dy / dist * stepd)
            moved = (nx, ny) != (e.x, e.y)
            e.d = facing(dx, dy, e.d)
            e.x, e.y, e.a = nx, ny, "walk" if moved else "idle"
            e.ver += 1
        elif e.a != "idle":
            e.a = "idle"
            e.ver += 1
        return True

    def _respawn_mob(self, e: Entity) -> None:
        hx, hy, hw, hh = e.home
        t = self.world.free_tile(hx, hy, hw, hh, self.rnd)
        if t:
            e.x, e.y = t[0] * TILE + 8, t[1] * TILE + 8
        e.hp, e.a, e.target, e.tx = e.mx, "idle", None, None
        e.ver += 1

    def _hurt(self, p: Player, dmg: int, by: Entity, now: float) -> None:
        e = p.ent
        dmg = max(1, round(dmg - p.defense()))
        e.hp = max(0, e.hp - dmg)
        p.last_hurt = now
        e.ver += 1
        self.fx(e.x, e.y, {"k": "hurt", "id": e.id, "dmg": dmg, "by": by.id}, e.room)
        self._later(p.send({"t": "me", "hp": round(e.hp), "mx": e.mx}))
        if e.hp <= 0:
            e.a = "dead"
            p.dead_until = now + RESPAWN_PLAYER
            for m in self.entities.values():
                if m.target == e.id:
                    m.target = None
            self.fx(e.x, e.y, {"k": "died", "id": e.id}, e.room)
            self._later(p.send({"t": "dead", "s": RESPAWN_PLAYER}))

    # --- the player's blows ------------------------------------------------------------------------------
    def strike(self, p: Player, move: str, ax: float, ay: float, now: float) -> list[dict]:
        """A swing / a skill from p towards (ax, ay): what it hit. Cool-downs are the server's."""
        e = p.ent
        if e.a == "dead":
            return []
        if move == "swing":
            if now < p.next_swing:
                return []
            p.combo = p.combo + 1 if now - p.last_swing < COMBO_GAP and p.combo < 3 else 1
            p.last_swing = now
            cd, reach, half, mult, kb = SWING
            if p.combo == 3:
                mult, kb = COMBO_LAST, kb * 1.8
            p.next_swing = now + cd
        else:
            if move not in SKILLS or now < p.next_skill.get(move, 0):
                return []
            cd, reach, half, mult, kb = SKILLS[move]
            p.next_skill[move] = now + cd
        e.d = facing(ax, ay, e.d)
        e.ver += 1
        base = p.dmg_base()
        cos_half = math.cos(math.radians(half))
        hits = []
        for m in list(self.entities.values()):
            if m.home is None or m.a == "dead" or m.room != e.room:
                continue
            dx, dy = m.x - e.x, m.y - e.y
            dist = math.hypot(dx, dy)
            if dist > reach + 6:
                continue
            if dist > 8 and half < 180 and (dx * ax + dy * ay) / dist < cos_half:
                continue
            crit = self.rnd.random() < CRIT[0]
            dmg = max(1, round(base * mult * (CRIT[1] if crit else 1) * self.rnd.uniform(0.9, 1.1)))
            m.hp -= dmg
            if dist > 0.5:
                m.x, m.y = self.world.slide(m.x, m.y, m.x + dx / dist * kb, m.y + dy / dist * kb)
            m.target = m.target or e.id
            if m.a == "atk" and move != "swing":
                m.a = "idle"                                           # a skill breaks a wind-up
            m.ver += 1
            hit = {"id": m.id, "dmg": dmg, **({"crit": 1} if crit else {})}
            if m.hp <= 0:
                m.hp, m.a, m.target = 0, "dead", None
                m.back_at = now + (MOBS.get(m.kind, MOBS["rat"])[8] if m.room == WORLD else 1.2)
                hit["kill"] = 1
                r = self.rifts.get(m.room)
                if r:
                    r.kills += 1
                self._reward(p, m, now)
            hits.append(hit)
        self.fx(e.x, e.y, {"k": move, "id": e.id, "ax": round(ax, 2), "ay": round(ay, 2), "n": p.combo if move == "swing" else 0, "hits": hits}, e.room)
        return hits

    # --- sending -----------------------------------------------------------------------------------------
    async def flush(self) -> None:
        """Each player gets what is new around them: newcomers in full, changes short, the ones gone by id, and the
        fight events that happened near them."""
        sends = []
        fx, self._fx = self._fx, []
        for p in list(self.players.values()):
            me = p.ent
            new, upd, seen = [], [], set()
            for e in self.entities.values():
                if e is me or e.room != me.room or abs(e.x - me.x) > VIEW or abs(e.y - me.y) > VIEW:
                    continue
                seen.add(e.id)
                v = p.sent.get(e.id)
                if v is None:
                    new.append(e.full())
                elif v != e.ver:
                    upd.append(e.short())
                p.sent[e.id] = e.ver
            gone = [i for i in p.sent if i not in seen]
            for i in gone:
                del p.sent[i]
            events = [ev for room, x, y, ev in fx if room == me.room and abs(x - me.x) <= VIEW and abs(y - me.y) <= VIEW]
            if new or upd or gone or events:
                sends.append(p.send({"t": "u", **({"n": new} if new else {}), **({"u": upd} if upd else {}),
                                     **({"g": gone} if gone else {}), **({"fx": events} if events else {})}))
        if sends:
            await asyncio.gather(*sends)

    # --- one player -------------------------------------------------------------------------------------
    def _load(self, uid: int) -> dict | None:
        rows = self.db._q("SELECT x, y, armor, weapon, data FROM y2_players WHERE uid=?", (uid,))
        return dict(rows[0]) if rows else None

    def _save(self, p: Player) -> None:
        e = p.ent
        x, y = (e.x, e.y) if e.room == WORLD else (self.portal[0], self.portal[1] + 24)     # out of a rift: the hub
        self.db._q("INSERT INTO y2_players(uid, x, y, armor, weapon, data, updated) VALUES (?,?,?,?,?,?,?) "
                   "ON CONFLICT(uid) DO UPDATE SET x=excluded.x, y=excluded.y, armor=excluded.armor, weapon=excluded.weapon, "
                   "data=excluded.data, updated=excluded.updated", (p.uid, round(x, 1), round(y, 1), e.armor, e.weapon,
                                                           json.dumps(p.data(), separators=(",", ":"), ensure_ascii=False), int(time.time())))
        p.dirty = False

    async def session(self, recv, send, uid: int, nick: str) -> None:
        """recv() -> str | None; send(str). The YanOS user is checked by the caller."""
        for p in list(self.players.values()):                    # the same person in another window: that one goes
            if p.uid == uid:
                await p.send({"t": "bye", "why": "elsewhere"})
                p.closed = True
                self._leave(p)
        if len(self.players) >= MAX_PLAYERS:
            await send(json.dumps({"t": "bye", "why": "full"}))
            return
        saved = self._load(uid)
        e = Entity(self._id("p"), "player", 0, 0)
        e.name = clean_text(nick, 24) or f"Player {uid % 1000}"
        if saved and not self.world.wall_at(saved["x"], saved["y"]):
            e.x, e.y = saved["x"], saved["y"]
        else:
            e.x, e.y = self.world.spawn_point(self.rnd)
        p = Player(self, uid, e, send)
        self._restore(p, saved)
        e.hp = e.mx = p.max_hp()
        self.entities[e.id] = e
        self.players[e.id] = p
        if not saved:
            self._save(p)
        await p.send(p.stats())
        await p.send({"t": "hello", "me": e.full(), "speed": SPEED, "hp": e.hp, "mx": e.mx,
                      "cd": {"swing": SWING[0], "dash": DASH[0], "dashT": DASH[1], "dashX": DASH[2],
                             **{k: v[0] for k, v in SKILLS.items()}},
                      "portal": [round(self.portal[0]), round(self.portal[1])],
                      "rifts": {k: {"lvl": v["lvl"], "boss": v["boss"], "mobs": list(v["mobs"])} for k, v in RIFTS.items()}})
        await self._chat_all({"t": "sys", "k": "joined", "name": e.name})
        log.info("yan2mp: %s in (%d online)", e.name, len(self.players))
        try:
            while not p.closed:
                raw = await recv()
                if raw is None:
                    break
                try:
                    msg = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(msg, dict):
                    await self.handle(p, msg)
        finally:
            if self.players.get(e.id) is p:
                self._leave(p)
                await self._chat_all({"t": "sys", "k": "left", "name": e.name})

    def _leave(self, p: Player) -> None:
        self._save(p)
        self.players.pop(p.ent.id, None)
        self.entities.pop(p.ent.id, None)
        r = self.rifts.get(p.ent.room)
        if r:
            r.players.discard(p.ent.id)
        for m in self.entities.values():
            if m.target == p.ent.id:
                m.target = None

    async def _chat_all(self, msg: dict) -> None:
        await asyncio.gather(*(q.send(msg) for q in list(self.players.values())))

    def _notice(self, p: Player) -> None:
        """Monsters that see the player come for them."""
        e = p.ent
        if e.room == WORLD and self.world.in_safe(e.x, e.y):
            return
        for m in self.entities.values():
            if m.home is None or m.target or m.a == "dead" or m.room != e.room:
                continue
            sees = MOBS.get(m.kind, MOBS["rat"])[4]
            if abs(m.x - e.x) <= sees and abs(m.y - e.y) <= sees and math.hypot(m.x - e.x, m.y - e.y) <= sees:
                m.target, m.tx, m.ty = e.id, None, None

    async def handle(self, p: Player, msg: dict) -> None:
        kind, e = msg.get("t"), p.ent
        now = time.monotonic()
        if kind == "m":
            if e.a == "dead":
                return
            try:
                x, y = float(msg["x"]), float(msg["y"])
            except (KeyError, TypeError, ValueError):
                return
            dt = min(1.0, now - p.last_move)
            p.last_move = now
            fast = DASH[2] if now < p.dash_until + 0.25 else 1.0
            limit = SPEED * fast * dt * 1.5 + 12
            if not math.isfinite(x) or not math.isfinite(y) or math.hypot(x - e.x, y - e.y) > limit or self.world.wall_at(x, y):
                await p.send({"t": "pos", "x": round(e.x), "y": round(e.y)})      # can not be true: back where it was
                return
            d = msg.get("d") if msg.get("d") in ("up", "down", "left", "right") else e.d
            a = msg.get("a") if msg.get("a") in ("idle", "walk", "atk") else "idle"
            if (x, y, d, a) != (e.x, e.y, e.d, e.a):
                e.x, e.y, e.d, e.a = x, y, d, a
                e.ver += 1
                p.dirty = True
            self._notice(p)
            self._pickup(p, now)
            door = self.world.doors.get((int(x // TILE), int(y // TILE))) if e.room == WORLD else None
            if door:
                e.x, e.y = door["tx"] * TILE + 8, door["ty"] * TILE + 8
                e.d = {"u": "up", "d": "down", "l": "left", "r": "right"}.get(door.get("to"), "down")
                e.a = "idle"
                e.ver += 1
                for m in self.entities.values():
                    if m.target == e.id:
                        m.target = None
                await p.send({"t": "pos", "x": round(e.x), "y": round(e.y), "d": e.d, "door": 1})
        elif kind in ("atk", "skill"):
            ax, ay = unit(msg.get("ax"), msg.get("ay"), e.d)
            self.strike(p, "swing" if kind == "atk" else str(msg.get("k")), ax, ay, now)
        elif kind == "dash":
            if e.a != "dead" and now >= p.next_dash:
                p.next_dash, p.dash_until = now + DASH[0], now + DASH[1]
                ax, ay = unit(msg.get("ax"), msg.get("ay"), e.d)
                self.fx(e.x, e.y, {"k": "dash", "id": e.id, "ax": round(ax, 2), "ay": round(ay, 2)}, e.room)
        elif kind == "rift":
            await self._rift_msg(p, msg, now)
        elif kind == "talk":
            npc = self.entities.get(str(msg.get("id")))
            if npc and npc.npc and npc.room == e.room and math.hypot(npc.x - e.x, npc.y - e.y) <= TALK_REACH and e.a != "dead":
                step = p.story["step"]
                done = self._story(p, "talk", npc.kind)
                await p.send({"t": "talk", "id": npc.id, "k": npc.kind, "step": step, "done": done})
        elif kind == "drink":
            if e.a != "dead" and p.potions > 0 and now >= p.next_potion and e.hp < e.mx:
                p.potions -= 1
                p.next_potion = now + POTION_CD
                e.hp = min(e.mx, e.hp + e.mx * POTION_HEAL)
                e.ver += 1
                p.dirty = True
                self.fx(e.x, e.y, {"k": "heal", "id": e.id}, e.room)
                await p.send({"t": "me", "hp": round(e.hp), "mx": e.mx})
                await p.send(p.stats())
        elif kind == "equip":
            it = p.item(str(msg.get("id")))
            if it and e.a != "dead":
                p.eq[item_kind(it["b"])] = it["id"]
                self._dress(p)
                await p.send(p.stats())
                await p.send({"t": "me", "hp": round(e.hp), "mx": e.mx})
        elif kind == "sell":
            it = p.item(str(msg.get("id")))
            if it and it["id"] not in p.eq.values():
                p.bag.remove(it)
                p.gold += item_price(it)
                p.dirty = True
                await p.send(p.stats())
        elif kind == "chat":
            text = clean_text(msg.get("text"))
            if not text or now - p.last_chat < 0.8:
                return
            p.last_chat = now
            out = {"t": "chat", "id": e.id, "name": e.name, "text": text}
            await asyncio.gather(*(q.send(out) for q in list(self.players.values())
                                   if q.ent.room == e.room and abs(q.ent.x - e.x) <= VIEW * 2 and abs(q.ent.y - e.y) <= VIEW * 2))

    # --- growing ------------------------------------------------------------------------------------------
    def _restore(self, p: Player, saved: dict | None) -> None:
        try:
            d = json.loads(saved["data"]) if saved and saved.get("data") else {}
        except ValueError:
            d = {}
        p.level = max(1, min(MAX_LEVEL, int(d.get("lv", 1))))
        p.xp, p.gold = max(0, int(d.get("xp", 0))), max(0, int(d.get("gold", 0)))
        p.potions = max(0, min(POTION_MAX, int(d.get("pot", 2))))
        p.kills = int(d.get("kills", 0))
        p.bag = [i for i in d.get("bag", []) if isinstance(i, dict) and (i.get("b") in WEAPONS or i.get("b") in ARMORS)
                 and i.get("r") in [r[0] for r in RARITY] and i.get("id")][:BAG]
        p.eq = {k: v for k, v in (d.get("eq") or {}).items() if k in ("weapon", "armor") and p.item(v)}
        p.daily = d.get("daily") or {}
        story = d.get("story") or {}
        p.story = {"step": max(0, min(len(STORY), int(story.get("step", 0)))), "have": max(0, int(story.get("have", 0)))}
        if not p.equipped("weapon"):                     # a first visit (or an old save): the starting kit
            it = self._new_item(saved["weapon"] if saved and saved.get("weapon") in WEAPONS else "sword1", "common")
            p.bag.insert(0, it)
            p.eq["weapon"] = it["id"]
        if not p.equipped("armor"):
            it = self._new_item(saved["armor"] if saved and saved.get("armor") in ARMORS else "clotharmor", "common")
            p.bag.insert(1, it)
            p.eq["armor"] = it["id"]
        self._dress(p)
        self._daily_reset(p)

    def _new_item(self, base: str, rarity: str) -> dict:
        return {"id": self._id("i") + f"{self.rnd.randrange(1 << 20):05x}", "b": base, "r": rarity}

    def _dress(self, p: Player) -> None:
        """The sprites others see follow what is worn; health follows the armour."""
        e = p.ent
        w, a = p.equipped("weapon"), p.equipped("armor")
        e.weapon, e.armor = (w["b"] if w else WEAPONS[0]), (a["b"] if a else ARMORS[0])
        e.mx = p.max_hp()
        e.hp = min(e.hp or e.mx, e.mx)
        e.ver += 1
        p.dirty = True
        for q in self.players.values():                 # others get the new look in full
            q.sent.pop(e.id, None)

    def _daily_reset(self, p: Player) -> None:
        today = time.strftime("%Y-%m-%d", time.gmtime())
        if p.daily.get("day") != today:
            rnd = random.Random(f"{today}:{p.uid}")
            p.daily = {"day": today, "tasks": [{"k": k, "need": n, "have": 0, "gold": g, "xp": x, "done": False}
                                                for k, n, g, x in rnd.sample(DAILY, 3)]}

    def _daily(self, p: Player, kind: str, n: int = 1) -> None:
        self._daily_reset(p)
        for t in p.daily["tasks"]:
            if t["k"] == kind and not t["done"]:
                t["have"] = min(t["need"], t["have"] + n)
                if t["have"] >= t["need"]:
                    t["done"] = True
                    p.gold += t["gold"]
                    self._grant_xp(p, t["xp"])
                    self._later(p.send({"t": "task", "k": kind, "gold": t["gold"], "xp": t["xp"]}))
        p.dirty = True

    def _story(self, p: Player, what: str, of: str) -> bool:
        """Something happened that may move p's story on. True when it finished the current step."""
        step = p.story["step"]
        if step >= len(STORY):
            return False
        st = STORY[step]
        if what == "talk" and st.get("talk") == of:
            finished = True
        elif what == "kill" and st.get("kill") == of:
            p.story["have"] += 1
            finished = p.story["have"] >= st["n"]
        elif what == "rift" and st.get("rift") == of:
            finished = True
        else:
            return False
        p.dirty = True
        if finished:
            p.story = {"step": step + 1, "have": 0}
            p.gold += st.get("gold", 0)
            if st.get("xp"):
                self._grant_xp(p, st["xp"])
            if st.get("item") and len(p.bag) < BAG:
                p.bag.append(self._new_item(*st["item"]))
            self._later(p.send({"t": "story", "done": step, "gold": st.get("gold", 0), "xp": st.get("xp", 0),
                                **({"item": list(st["item"])} if st.get("item") else {})}))
        self._later(p.send(p.stats()))
        return finished

    def _grant_xp(self, p: Player, xp: int) -> None:
        if p.level >= MAX_LEVEL:
            return
        p.xp += xp
        up = False
        while p.level < MAX_LEVEL and p.xp >= need_xp(p.level):
            p.xp -= need_xp(p.level)
            p.level += 1
            up = True
        if up:
            e = p.ent
            e.mx = p.max_hp()
            e.hp = e.mx
            e.ver += 1
            self.fx(e.x, e.y, {"k": "level", "id": e.id, "lv": p.level}, e.room)
            self._later(p.send({"t": "me", "hp": round(e.hp), "mx": e.mx}))
        p.dirty = True

    def _reward(self, killer: Player, m: Entity, now: float) -> None:
        """Experience and gold for a kill: in a rift everyone in it gets them, in the world the one who struck."""
        xp = MOB_XP.get(m.kind, 5) * (6 if m.elite else 1)
        r = self.rifts.get(m.room)
        team = [self.players[i] for i in (r.players if r else [killer.ent.id]) if i in self.players]
        for q in team:
            q.kills += 1
            self._daily(q, "kills")
            self._story(q, "kill", m.kind)
            if m.elite:
                self._daily(q, "elites")
                self._daily(q, "bosses")
            q.gold += max(1, xp // 2 + self.rnd.randrange(3))
            self._grant_xp(q, round(xp * (1.5 if r else 1)))
        if m.elite:
            self._drop(killer, m.x, m.y, now, tier=TIER.get(m.kind, 0) + 1, rich=True)
        elif self.rnd.random() < (0.10 if r else 0.06):
            self._drop(killer, m.x, m.y, now, tier=TIER.get(m.kind, 0))
        if self.rnd.random() < 0.08:
            self._drop(killer, m.x, m.y, now, potion=True)
        for q in team:
            self._later(q.send(q.stats()))

    def _drop(self, p: Player, x: float, y: float, now: float, tier: int = 0, rich: bool = False, potion: bool = False) -> None:
        """Something on the ground that only p sees and picks up by walking over it."""
        if potion:
            thing = {"potion": 1, "b": "flask"}
        else:
            weapon = self.rnd.random() < 0.55
            pool = WEAPONS if weapon else ARMORS
            idx = max(0, min(len(pool) - 1, tier + self.rnd.choice((-1, 0, 0, 1))))
            names, weights = [r[0] for r in RARITY], [r[1] for r in RARITY]
            if rich:
                weights = [20, 45, 27, 8]
            thing = {"item": self._new_item(pool[idx], self.rnd.choices(names, weights)[0])}
            thing["b"] = thing["item"]["b"]
        lid = self._id("l")
        jx, jy = self.rnd.uniform(-6, 6), self.rnd.uniform(-6, 6)
        if self.world.wall_at(x + jx, y + jy):
            jx = jy = 0
        p.loot[lid] = {"x": x + jx, "y": y + jy, "until": now + LOOT_TTL, **thing}
        self._later(p.send({"t": "loot", "add": [{"id": lid, "x": round(x + jx), "y": round(y + jy), "b": thing["b"],
                                                  **({"r": thing["item"]["r"]} if "item" in thing else {})}]}))

    def _pickup(self, p: Player, now: float) -> None:
        e, gone = p.ent, []
        for lid, l in list(p.loot.items()):
            if now > l["until"]:
                gone.append(lid)
            elif math.hypot(l["x"] - e.x, l["y"] - e.y) <= 14:
                if l.get("potion"):
                    if p.potions >= POTION_MAX:
                        continue
                    p.potions += 1
                else:
                    if len(p.bag) >= BAG:
                        continue                        # the bag is full: it stays on the ground
                    p.bag.append(l["item"])
                gone.append(lid)
                self._later(p.send({"t": "got", **({"item": l["item"]} if "item" in l else {"potion": 1})}))
        for lid in gone:
            p.loot.pop(lid, None)
        if gone:
            p.dirty = True
            self._later(p.send({"t": "loot", "del": gone}))
            self._later(p.send(p.stats()))

    # --- rifts -------------------------------------------------------------------------------------------
    def _nearest(self, m: Entity) -> Player | None:
        best, bd = None, 1e9
        for p in self.players.values():
            if p.ent.room == m.room and p.ent.a != "dead":
                d = math.hypot(p.ent.x - m.x, p.ent.y - m.y)
                if d < bd:
                    best, bd = p, d
        return best

    def _rift_start(self, kind: str) -> tuple[float, float] | None:
        """A start in the rift's region on ground big enough to fight on."""
        x, y, w, h = RIFTS[kind]["region"]
        for _ in range(40):
            t = self.world.free_tile(x, y, w, h, self.rnd)
            if t and len(self.world.reach(t[0], t[1], 8)) >= 120:
                return t[0] * TILE + 8, t[1] * TILE + 8
        return None

    def _room_send(self, r: Rift, msg: dict) -> None:
        for pid in list(r.players):
            p = self.players.get(pid)
            if p:
                self._later(p.send(msg))

    def _spawn_wave(self, r: Rift, boss: bool = False) -> None:
        """Monsters come out of the ground around the players, where one can walk to them, not on top of them."""
        alive = [self.players[i] for i in r.players if i in self.players]
        if not alive:
            return
        cfg, n = RIFTS[r.kind], len(alive)
        anchor = self.rnd.choice(alive).ent
        tiles = [t for t, d in self.world.reach(int(anchor.x // TILE), int(anchor.y // TILE), 11).items() if d >= 5] or \
                [(int(anchor.x // TILE), int(anchor.y // TILE))]
        count = 1 if boss else 5 + 3 * r.wave + 2 * (n - 1)
        for _ in range(count):
            t = self.rnd.choice(tiles)
            kind = cfg["boss"] if boss else self.rnd.choice(cfg["mobs"])
            m = self._mob(kind, t, (t[0] - 2, t[1] - 2, 5, 5), room=r.id)
            if boss:                                             # tougher in higher rifts and with more players
                m.elite, m.mult = True, 1.0 + 0.15 * cfg["lvl"]
                m.hp = m.mx = MOBS.get(kind, MOBS["rat"])[0] * (3 + cfg["lvl"] + 2 * n)
                r.boss = m.id
            else:
                m.hp = m.mx = round(m.mx * (1 + 0.25 * (n - 1)))
            p = self._nearest(m)
            m.target = p.ent.id if p else None
            r.mobs.add(m.id)

    def _rift_tick(self, r: Rift, now: float) -> None:
        if not r.players:
            for mid in r.mobs:
                self.entities.pop(mid, None)
            self.rifts.pop(r.id, None)
            return
        if r.state in ("start", "pause") and now >= r.next_at:
            r.wave += 1
            r.state = "wave"
            self._spawn_wave(r)
            self._room_send(r, {"t": "rift", "ev": "wave", "n": r.wave, "of": WAVES})
        elif r.state == "wave" and not any(self.entities.get(m) and self.entities[m].a != "dead" for m in r.mobs):
            if r.wave < WAVES:
                r.state, r.next_at = "pause", now + 2.5
            else:
                r.state = "boss"
                self._spawn_wave(r, boss=True)
                self._room_send(r, {"t": "rift", "ev": "boss", "k": RIFTS[r.kind]["boss"]})
        elif r.state == "boss":
            b = self.entities.get(r.boss)
            if not b or b.a == "dead":
                r.state, r.next_at = "done", now + 12
                for pid in list(r.players):
                    q = self.players.get(pid)
                    if q:
                        lvl = RIFTS[r.kind]["lvl"]
                        q.gold += 40 * lvl
                        self._daily(q, "rifts")
                        self._story(q, "rift", r.kind)
                        self._grant_xp(q, 60 * lvl)
                        self._drop(q, q.ent.x + 12, q.ent.y, now, tier=lvl + 1, rich=True)
                        self._later(q.send(q.stats()))
                self._room_send(r, {"t": "rift", "ev": "done", "s": round(now - r.started), "kills": r.kills, "back": 12})
        elif r.state in ("done", "fail") and now >= r.next_at:
            for pid in list(r.players):
                p = self.players.get(pid)
                if p:
                    self._to_hub(p)
        if r.state not in ("done", "fail") and now - r.started > RIFT_LIMIT:
            r.state, r.next_at = "fail", now + 5
            self._room_send(r, {"t": "rift", "ev": "fail", "back": 5})

    def _enter(self, p: Player, r: Rift, xy: tuple[float, float]) -> None:
        e = p.ent
        old = self.rifts.get(e.room)
        if old:
            old.players.discard(e.id)
        if e.a == "dead" or e.hp <= 0:
            e.hp = e.mx
        e.room, (e.x, e.y), e.a = r.id, xy, "idle"
        e.ver += 1
        r.players.add(e.id)
        p.sent.clear()
        self._later(p.send({"t": "room", "room": r.id, "kind": r.kind, "wave": r.wave, "of": WAVES, "state": r.state}))
        self._later(p.send({"t": "pos", "x": round(e.x), "y": round(e.y), "d": e.d, "door": 1}))

    def _to_hub(self, p: Player) -> None:
        e = p.ent
        r = self.rifts.get(e.room)
        if r:
            r.players.discard(e.id)
        e.room, e.x, e.y, e.a, e.d = WORLD, self.portal[0], self.portal[1] + 24, "idle", "down"
        e.hp = max(e.hp, 1) if e.hp > 0 else e.mx
        e.ver += 1
        p.sent.clear()
        self._later(p.send({"t": "room", "room": WORLD}))
        self._later(p.send({"t": "pos", "x": round(e.x), "y": round(e.y), "d": e.d, "door": 1}))
        self._later(p.send({"t": "me", "hp": round(e.hp), "mx": e.mx}))

    async def _rift_msg(self, p: Player, msg: dict, now: float) -> None:
        e, act = p.ent, msg.get("act")
        at_portal = e.room == WORLD and math.hypot(e.x - self.portal[0], e.y - self.portal[1]) <= 40
        if act == "list":
            await p.send({"t": "rifts", "open": [r.info() for r in self.rifts.values()
                                                 if r.state not in ("done", "fail") and len(r.players) < RIFT_SIZE]})
        elif act == "open" and at_portal and e.a != "dead" and msg.get("kind") in RIFTS:
            start = self._rift_start(msg["kind"])
            if not start:
                return
            r = Rift(self._id("r"), msg["kind"], start, now)
            r.host = e.name
            self.rifts[r.id] = r
            self._enter(p, r, start)
        elif act == "join" and at_portal and e.a != "dead":
            r = self.rifts.get(str(msg.get("id")))
            if not r or r.state in ("done", "fail") or len(r.players) >= RIFT_SIZE:
                await p.send({"t": "rift", "ev": "gone"})
                return
            mates = [self.players[i].ent for i in r.players if i in self.players]
            self._enter(p, r, (mates[0].x, mates[0].y) if mates else r.start)
        elif act == "leave" and e.room != WORLD:
            self._to_hub(p)
