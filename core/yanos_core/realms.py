"""Realms: a small turn-based strategy on a block map for 2-4 players (people or the computer).

Each realm has a castle (income 5, where units are hired) and takes villages (income 2). Units: warrior, archer,
knight, catapult. On your turn every unit may move once and attack once (a catapult does not attack after moving);
units that end on a village or a castle take it. Whoever loses the castle is out; the last realm wins (after 60 rounds:
the one with the most villages). Online games are played turn by turn whenever people have time — the bell says when
it is your turn. The server keeps the rules: every action is checked here, the computer plays here too.
"""
from __future__ import annotations

import json
import random
import re
import secrets
import time
from collections import deque

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

SIZE = 12
UNITS = {           # cost, hp, attack, defence, move, range min, range max
    "warrior": (4, 10, 5, 2, 3, 1, 1),
    "archer": (5, 8, 4, 1, 3, 2, 3),
    "knight": (8, 14, 7, 3, 5, 1, 1),
    "catapult": (10, 8, 9, 0, 2, 2, 4),
}
TERRAIN = {"p": (1, 0), "f": (2, 1), "m": (3, 2), "w": (99, 0)}   # move cost, defence bonus (village / castle stand on plains)
COLORS = ["#e5484d", "#2f6fed", "#2fa36b", "#e0a41f"]
MAX_ROUNDS = 60
CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ"


def make_map(seed: int, players: int) -> dict:
    rnd = random.Random(seed)
    t = [["p"] * SIZE for _ in range(SIZE)]
    for _ in range(9):                                     # clumps of forest, mountains and lakes; most of the land stays open
        kind = rnd.choice("fffmmw")
        cx, cy, r = rnd.randrange(SIZE), rnd.randrange(SIZE), rnd.randint(1, 2)
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r, cx + r + 1):
                if 0 <= x < SIZE and 0 <= y < SIZE and rnd.random() < 0.55:
                    t[y][x] = kind
    corners = [(1, 1), (SIZE - 2, SIZE - 2), (SIZE - 2, 1), (1, SIZE - 2)][:players]
    castles = []
    for i, (x, y) in enumerate(corners):
        for yy in range(y - 2, y + 3):                     # open land around every castle
            for xx in range(x - 2, x + 3):
                if 0 <= xx < SIZE and 0 <= yy < SIZE:
                    t[yy][xx] = "p"
        castles.append({"x": x, "y": y, "owner": i})
    villages, tries = [], 0
    while len(villages) < 8 + players and tries < 500:
        tries += 1
        x, y = rnd.randrange(SIZE), rnd.randrange(SIZE)
        if t[y][x] == "w" or any(abs(c["x"] - x) + abs(c["y"] - y) < 3 for c in castles) or any(abs(v["x"] - x) + abs(v["y"] - y) < 2 for v in villages):
            continue
        t[y][x] = "p"
        villages.append({"x": x, "y": y, "owner": -1})
    return {"terrain": ["".join(r) for r in t], "castles": castles, "villages": villages}


class Game:
    """The rules on one game's state (a plain dict that is stored as JSON)."""

    def __init__(self, s: dict):
        self.s = s

    # --- helpers ---
    def unit(self, uid: int):
        return next((u for u in self.s["units"] if u["id"] == uid), None)

    def at(self, x: int, y: int):
        return next((u for u in self.s["units"] if u["x"] == x and u["y"] == y), None)

    def cost(self, x: int, y: int) -> int:
        if not (0 <= x < SIZE and 0 <= y < SIZE):
            return 99
        return TERRAIN[self.s["map"]["terrain"][y][x]][0]

    def defence(self, x: int, y: int) -> int:
        bonus = TERRAIN[self.s["map"]["terrain"][y][x]][1]
        if any(c["x"] == x and c["y"] == y for c in self.s["map"]["castles"]):
            bonus += 2
        return bonus

    def reach(self, u: dict) -> dict:
        """Cells a unit can walk to this turn (enemy units block the way; own units can be passed)."""
        if u["moved"]:
            return {(u["x"], u["y"]): 0}
        mv = UNITS[u["kind"]][4]
        best = {(u["x"], u["y"]): 0}
        q = deque([(u["x"], u["y"])])
        while q:
            x, y = q.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                c = best[(x, y)] + self.cost(nx, ny)
                if c > mv or best.get((nx, ny), 99) <= c:
                    continue
                o = self.at(nx, ny)
                if o and o["owner"] != u["owner"]:
                    continue
                best[(nx, ny)] = c
                q.append((nx, ny))
        return {k: v for k, v in best.items() if not self.at(*k) or k == (u["x"], u["y"])}

    def targets(self, u: dict) -> list[dict]:
        if u["attacked"] or (u["kind"] == "catapult" and u["moved"]):
            return []
        lo, hi = UNITS[u["kind"]][5], UNITS[u["kind"]][6]
        return [o for o in self.s["units"] if o["owner"] != u["owner"] and lo <= abs(o["x"] - u["x"]) + abs(o["y"] - u["y"]) <= hi]

    def damage(self, a: dict, d: dict) -> int:
        atk = UNITS[a["kind"]][2] * (0.5 + 0.5 * a["hp"] / UNITS[a["kind"]][1])
        return max(1, round(atk - UNITS[d["kind"]][3] - self.defence(d["x"], d["y"]) * 0.5))

    def take(self, u: dict) -> None:
        m = self.s["map"]
        for p in m["villages"] + m["castles"]:
            if p["x"] == u["x"] and p["y"] == u["y"] and p["owner"] != u["owner"]:
                was = p["owner"]
                p["owner"] = u["owner"]
                if p in m["castles"] and was >= 0:
                    self.eliminate(was)

    def eliminate(self, who: int) -> None:
        self.s["players"][who]["alive"] = False
        self.s["units"] = [u for u in self.s["units"] if u["owner"] != who]
        for v in self.s["map"]["villages"]:
            if v["owner"] == who:
                v["owner"] = -1
        self.log(f"out:{who}")

    def log(self, text: str) -> None:
        self.s["log"] = (self.s.get("log") or [])[-30:] + [text]

    def income(self, who: int) -> int:
        m = self.s["map"]
        return 5 * sum(1 for c in m["castles"] if c["owner"] == who) + 2 * sum(1 for v in m["villages"] if v["owner"] == who)

    # --- actions of the player whose turn it is ---
    def act(self, who: int, a: dict) -> str | None:
        s = self.s
        if s["status"] != "play" or s["turn"] != who:
            return "not_your_turn"
        k = a.get("t")
        if k == "move":
            u = self.unit(int(a.get("u", -1)))
            if not u or u["owner"] != who or u["moved"]:
                return "bad_unit"
            to = (int(a.get("x", -1)), int(a.get("y", -1)))
            if to not in self.reach(u):
                return "too_far"
            u["x"], u["y"], u["moved"] = to[0], to[1], True
            self.take(u)
            return None
        if k == "attack":
            u, d = self.unit(int(a.get("u", -1))), self.unit(int(a.get("target", -1)))
            if not u or not d or u["owner"] != who or d not in self.targets(u):
                return "bad_target"
            d["hp"] -= self.damage(u, d)
            u["attacked"] = True
            if u["kind"] != "catapult":
                u["moved"] = True
            if d["hp"] <= 0:
                s["units"].remove(d)
            elif UNITS[d["kind"]][5] <= abs(d["x"] - u["x"]) + abs(d["y"] - u["y"]) <= UNITS[d["kind"]][6] and UNITS[d["kind"]][6] == 1:
                u["hp"] -= max(1, self.damage(d, u) - 1)                # a melee defender strikes back
                if u["hp"] <= 0:
                    s["units"].remove(u)
            return None
        if k == "recruit":
            kind = a.get("kind")
            castle = next((c for c in s["map"]["castles"] if c["owner"] == who), None)
            if kind not in UNITS or not castle or self.at(castle["x"], castle["y"]) or s["players"][who]["gold"] < UNITS[kind][0]:
                return "cannot_recruit"
            s["players"][who]["gold"] -= UNITS[kind][0]
            s["next_id"] += 1
            s["units"].append({"id": s["next_id"], "kind": kind, "owner": who, "x": castle["x"], "y": castle["y"], "hp": UNITS[kind][1], "moved": True, "attacked": True})
            return None
        if k == "end":
            self.next_turn()
            return None
        return "unknown"

    def next_turn(self) -> None:
        s = self.s
        alive = [i for i, p in enumerate(s["players"]) if p["alive"]]
        if len(alive) <= 1:
            s["status"], s["winner"] = "over", alive[0] if alive else -1
            return
        n = len(s["players"])
        nxt = s["turn"]
        for _ in range(n):
            nxt = (nxt + 1) % n
            if s["players"][nxt]["alive"]:
                break
        if nxt <= s["turn"]:
            s["round"] += 1
        s["turn"] = nxt
        if s["round"] > MAX_ROUNDS:
            best = max(alive, key=lambda i: sum(1 for v in s["map"]["villages"] if v["owner"] == i))
            s["status"], s["winner"] = "over", best
            return
        p = s["players"][nxt]
        p["gold"] += self.income(nxt)
        for u in s["units"]:
            if u["owner"] == nxt:
                u["moved"] = u["attacked"] = False
        s["updated"] = int(time.time())

    # --- the computer ---
    def ai_turn(self) -> None:
        who = self.s["turn"]
        me = self.s["players"][who]
        castle = next((c for c in self.s["map"]["castles"] if c["owner"] == who), None)
        if castle and not self.at(castle["x"], castle["y"]):
            for kind in ("knight", "archer", "warrior") if me["gold"] >= 12 else ("archer", "warrior"):
                if me["gold"] >= UNITS[kind][0] + (2 if kind != "warrior" else 0):
                    self.act(who, {"t": "recruit", "kind": kind})
                    break
        for u in [u for u in self.s["units"] if u["owner"] == who]:
            if u not in self.s["units"]:
                continue
            tg = self.targets(u)
            if not tg:                                       # walk toward the best goal: an enemy castle, a free village or an enemy
                goals = [(c["x"], c["y"]) for c in self.s["map"]["castles"] if c["owner"] != who and c["owner"] >= 0]
                goals += [(v["x"], v["y"]) for v in self.s["map"]["villages"] if v["owner"] != who]
                goals += [(o["x"], o["y"]) for o in self.s["units"] if o["owner"] != who]
                cells = self.reach(u)
                if goals and cells:
                    best = min(cells, key=lambda c: (min(abs(c[0] - g[0]) + abs(c[1] - g[1]) for g in goals), -self.defence(*c)))
                    self.act(who, {"t": "move", "u": u["id"], "x": best[0], "y": best[1]})
                tg = self.targets(u)
            if tg:
                t = min(tg, key=lambda o: o["hp"])
                self.act(who, {"t": "attack", "u": u["id"], "target": t["id"]})
        self.act(who, {"t": "end"})


def new_state(seats: list[dict], seed: int) -> dict:
    m = make_map(seed, len(seats))
    units, nid = [], 0
    for i, c in enumerate(m["castles"]):
        nid += 1
        units.append({"id": nid, "kind": "warrior", "owner": i, "x": c["x"] + (1 if c["x"] < SIZE // 2 else -1), "y": c["y"], "hp": 10, "moved": False, "attacked": False})
    players = [{**seat, "color": COLORS[i], "gold": 10, "alive": True} for i, seat in enumerate(seats)]
    return {"map": m, "units": units, "players": players, "turn": 0, "round": 1, "status": "play", "winner": None, "next_id": nid, "log": [], "updated": int(time.time())}


class Realms:
    def __init__(self, db, games, can_use, notify=None):
        self.db, self.games, self.can_use, self.notify = db, games, can_use, notify
        self.remote_http = None         # async (request) -> response or None: the game's own process (gamehost.py)

    def routes(self, guard) -> list[Route]:
        r = [Route("/api/realms", self.mine), Route("/api/realms", self.create, methods=["POST"]),
             Route("/api/realms/join", self.join, methods=["POST"]),
             Route("/api/realms/{id}", self.get), Route("/api/realms/{id}/act", self.act, methods=["POST"]),
             Route("/api/realms/{id}", self.leave, methods=["DELETE"])]
        return [Route(x.path, guard(self._via_remote(x.endpoint)), methods=x.methods) for x in r]

    def _via_remote(self, handler):
        """To the game's own process when it runs (access is checked here first); else the game runs in the core."""
        async def h(request: Request):
            if self.remote_http and self._ok(request):
                resp = await self.remote_http(request)
                if resp is not None:
                    return resp
            return await handler(request)
        return h

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    def _load(self, gid: str) -> dict | None:
        rows = self._q("SELECT data FROM realms_games WHERE id=?", (gid,))
        return json.loads(rows[0]["data"]) if rows else None

    def _save(self, gid: str, s: dict) -> None:
        tgs = ",".join(str(p.get("tg") or 0) for p in s["players"])
        self._q("INSERT INTO realms_games(id, data, status, players, updated) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, "
                "status=excluded.status, players=excluded.players, updated=excluded.updated", (gid, json.dumps(s, separators=(",", ":")), s["status"], f",{tgs},", int(time.time())))

    def _ok(self, request: Request) -> bool:
        return self.can_use(request, "realms")

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _seat(self, s: dict, uid: int) -> int:
        return next((i for i, p in enumerate(s["players"]) if p.get("tg") == uid), -1)

    def _run_ai(self, gid: str, s: dict) -> None:
        g = Game(s)
        guard = 0
        while s["status"] == "play" and s["players"][s["turn"]].get("ai") and guard < 8:
            g.ai_turn()
            guard += 1
        if s["status"] == "play" and self.notify:
            p = s["players"][s["turn"]]
            if p.get("tg"):
                self.notify(p["tg"], "realms_turn", {"n": s["round"]}, f"/#/a/realms/{gid}")
        if s["status"] == "over" and not s.get("recorded"):
            s["recorded"] = True
            w = s["players"][s["winner"]] if s["winner"] is not None and s["winner"] >= 0 else None
            if w and w.get("tg"):
                try:
                    self.games.record(w["tg"], "realms", "wins", 1, 1, add=True)
                except Exception:  # noqa: BLE001
                    pass

    def view(self, gid: str, s: dict, uid: int) -> dict:
        return {"id": gid, "me": self._seat(s, uid), **{k: v for k, v in s.items() if k != "recorded"}, "units_info": UNITS, "terrain_info": TERRAIN}

    async def mine(self, request: Request) -> Response:
        uid = self._uid(request)
        if not self._ok(request):
            return Response(status_code=404)
        rows = self._q("SELECT id, data FROM realms_games WHERE players LIKE ? ORDER BY updated DESC LIMIT 30", (f"%,{uid},%",))
        out = []
        for r in rows:
            s = json.loads(r["data"])
            me = self._seat(s, uid)
            out.append({"id": r["id"], "status": s["status"], "round": s["round"], "my_turn": s["status"] == "play" and s["turn"] == me,
                        "players": [{"nick": p.get("nick"), "ai": bool(p.get("ai")), "color": p["color"], "alive": p["alive"]} for p in s["players"]],
                        "winner": s.get("winner"), "me": me, "code": s.get("code", ""), "waiting": s["status"] == "lobby"})
        return JSONResponse({"games": out})

    async def create(self, request: Request) -> Response:
        uid, b = self._uid(request), await request.json()
        if not self._ok(request):
            return Response(status_code=404)
        p = self.games.player(uid)
        if not p:
            return JSONResponse({"error": "no_nick"}, status_code=409)
        people = max(1, min(4, int(b.get("people") or 1)))
        bots = max(0, min(4 - people, int(b.get("bots") or 0)))
        if people + bots < 2:
            bots = 1
        gid = secrets.token_urlsafe(8)
        seats = [{"tg": uid, "nick": p["nick"]}] + [{"tg": 0, "nick": ""} for _ in range(people - 1)] + [{"tg": 0, "nick": "", "ai": True} for _ in range(bots)]
        s = new_state(seats, random.randrange(2 ** 30))
        for i, seat in enumerate(s["players"]):
            if seat.get("ai"):
                seat["nick"] = f"AI {i + 1}"
        if people > 1:
            s["status"] = "lobby"
            s["code"] = "".join(secrets.choice(CODE_ABC) for _ in range(5))
        self._save(gid, s)
        return JSONResponse({"id": gid, "code": s.get("code", "")})

    async def join(self, request: Request) -> Response:
        uid, b = self._uid(request), await request.json()
        p = self.games.player(uid)
        code = re.sub(r"[^A-Z]", "", str(b.get("code") or "").upper())[:5]
        if not self._ok(request) or not p or not code:
            return Response(status_code=404)
        for r in self._q("SELECT id, data FROM realms_games WHERE status='lobby'"):
            s = json.loads(r["data"])
            if s.get("code") != code:
                continue
            if self._seat(s, uid) >= 0:
                return JSONResponse({"id": r["id"]})
            seat = next((x for x in s["players"] if not x.get("tg") and not x.get("ai")), None)
            if not seat:
                return JSONResponse({"error": "full"}, status_code=409)
            seat["tg"], seat["nick"] = uid, p["nick"]
            if not any(not x.get("tg") and not x.get("ai") for x in s["players"]):
                s["status"] = "play"
                first = s["players"][0]
                if self.notify and first.get("tg"):
                    self.notify(first["tg"], "realms_turn", {"n": 1}, f"/#/a/realms/{r['id']}")
            self._save(r["id"], s)
            return JSONResponse({"id": r["id"]})
        return JSONResponse({"error": "no_game"}, status_code=404)

    async def get(self, request: Request) -> Response:
        uid, gid = self._uid(request), request.path_params["id"]
        s = self._load(gid)
        if not s or self._seat(s, uid) < 0:
            return Response(status_code=404)
        return JSONResponse(self.view(gid, s, uid))

    async def act(self, request: Request) -> Response:
        uid, gid = self._uid(request), request.path_params["id"]
        s = self._load(gid)
        if not s or self._seat(s, uid) < 0:
            return Response(status_code=404)
        b = await request.json()
        g, who = Game(s), self._seat(s, uid)
        for a in (b.get("acts") or [])[:40]:
            if isinstance(a, dict):
                err = g.act(who, a)
                if err:
                    return JSONResponse({"error": err, **self.view(gid, s, uid)}, status_code=409)
        self._run_ai(gid, s)
        self._save(gid, s)
        return JSONResponse(self.view(gid, s, uid))

    async def leave(self, request: Request) -> Response:
        """Give up a game (your realm leaves it) or delete a finished one from your list."""
        uid, gid = self._uid(request), request.path_params["id"]
        s = self._load(gid)
        if not s or self._seat(s, uid) < 0:
            return Response(status_code=404)
        me = self._seat(s, uid)
        if s["status"] == "play" and s["players"][me]["alive"]:
            g = Game(s)
            g.eliminate(me)
            if s["turn"] == me:
                g.next_turn()
            self._run_ai(gid, s)
        s["players"][me]["tg"] = -abs(uid)                 # out of my list, the game stays for the others
        self._save(gid, s)
        return JSONResponse({"ok": True})
