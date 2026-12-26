"""The rules of "Jani in the Magic Forest", the same as in web/launcher/apps/jani.js, and a solver that proves a level
can be finished (enemies and spikes are left out: they are about timing, not about the path).

Tiles: # R wall · ~ water · (space) void · . floor · J start · D door (opens when every yummy is taken) · o yummy
* star · H magic hat · B box · i ice (slide on) · > < ^ v wind arrows (push one more step) · A a spikes
K plate (switches every gate) · G gate, closed at start · g gate, open at start · T teleport (two per level).
"""
from __future__ import annotations

import json
import re
from collections import deque
from pathlib import Path

DIRS = {"U": (-1, 0), "D": (1, 0), "L": (0, -1), "R": (0, 1)}
ARROW = {">": (0, 1), "<": (0, -1), "^": (-1, 0), "v": (1, 0)}
WALK_ENEMY = set(".oiJ*Aa")
BOX_ON = set(".Ji")
SRC = Path(__file__).resolve().parents[1] / "yanos_core" / "web" / "launcher" / "apps" / "jani.js"


def levels(src: Path = SRC) -> list[dict]:
    m = re.search(r"/\*LEVELS\*/(.*?)/\*END\*/", src.read_text(encoding="utf-8"), re.S)
    return json.loads(m.group(1))


def solve(level: dict, limit: int = 400_000, path: bool = False, start_state=None, states: bool = False):
    grid = [list(row) for row in level["map"]]
    h, w = len(grid), max(len(r) for r in grid)
    for row in grid:
        row += [" "] * (w - len(row))
    tile = lambda r, c: grid[r][c] if 0 <= r < h and 0 <= c < w else " "  # noqa: E731
    items = [(r, c) for r in range(h) for c in range(w) if grid[r][c] == "o"]
    idx = {p: i for i, p in enumerate(items)}
    tps = [(r, c) for r in range(h) for c in range(w) if grid[r][c] == "T"]
    start = next((r, c) for r in range(h) for c in range(w) if grid[r][c] == "J")
    boxes0 = frozenset((r, c) for r in range(h) for c in range(w) if grid[r][c] == "B")
    full = (1 << len(items)) - 1

    def base(r, c, bridges, got):
        t = tile(r, c)
        if t == "~" and (r, c) in bridges:
            return "."
        if t == "B":
            return "."
        if t == "o" and got >> idx[(r, c)] & 1:
            return "."
        return t

    def free(r, c, bridges, gates, got, boxes):
        t = base(r, c, bridges, got)
        if t in "#R~ " or (r, c) in boxes:
            return False
        if t == "G":
            return gates
        if t == "g":
            return not gates
        if t == "D":
            return got == full
        return True

    s0 = start_state or (start, 0, boxes0, frozenset(), False)
    q = deque([(s0, 0)])
    seen = {s0: None}
    while q:
        (pos, got, boxes, bridges, gates), n = q.popleft()
        if len(seen) > limit:
            return None
        for d, (dr, dc) in DIRS.items():
            r, c = pos[0] + dr, pos[1] + dc
            nb, nbr = boxes, bridges
            if (r, c) in boxes:
                br, bc = r + dr, c + dc
                bt = base(br, bc, bridges, got)
                if (br, bc) in boxes or bt not in BOX_ON | {"~"}:
                    continue
                nb = boxes - {(r, c)}
                if bt == "~":
                    nbr = bridges | {(br, bc)}
                else:
                    nb = nb | {(br, bc)}
            elif not free(r, c, bridges, gates, got, boxes):
                continue
            g, gt, cur, mv, guard = got, gates, (r, c), (dr, dc), 0
            win = False
            while guard < 100:
                guard += 1
                t = base(*cur, nbr, g)
                if t == "D":
                    win = True
                    break
                if t == "o":
                    g |= 1 << idx[cur]
                if t == "K":
                    gt = not gt
                if t == "T" and len(tps) == 2:
                    cur = tps[1] if cur == tps[0] else tps[0]
                    break
                if t in ARROW:
                    mv = ARROW[t]
                elif t != "i":
                    break
                nxt = (cur[0] + mv[0], cur[1] + mv[1])
                if not free(*nxt, nbr, gt, g, nb):
                    break
                cur = nxt
            if win:
                if states:
                    continue
                if not path:
                    return n + 1
                moves, at = [d], (pos, got, boxes, bridges, gates)
                while seen[at]:
                    at, mv0 = seen[at]
                    moves.append(mv0)
                return "".join(reversed(moves))
            st = (cur, g, nb, nbr, gt)
            if st not in seen:
                seen[st] = ((pos, got, boxes, bridges, gates), d)
                q.append((st, n + 1))
    return set(seen) if states else None


def dead_ends(level: dict, limit: int = 20_000) -> list:
    """States Jani can reach but never finish from (stuck for good, only a restart helps). Small levels only."""
    every = solve(level, limit=limit, states=True)
    if every is None:
        return []
    return [st for st in every if not solve(level, limit=limit, start_state=st)]


def enemy_ok(level: dict) -> list[str]:
    """Each enemy walks a closed loop on plain floor."""
    bad = []
    grid = level["map"]
    for e in level.get("enemies", []):
        r, c = e["r"], e["c"]
        for step in e["p"]:
            dr, dc = DIRS[step]
            r, c = r + dr, c + dc
            if not (0 <= r < len(grid) and 0 <= c < len(grid[r])) or grid[r][c] not in WALK_ENEMY:
                bad.append(f"{e} leaves the floor at {r},{c}")
                break
        if (r, c) != (e["r"], e["c"]):
            bad.append(f"{e} does not come back")
        if grid[e["r"]][e["c"]] not in WALK_ENEMY:
            bad.append(f"{e} starts off the floor")
    return bad


def patrol_corridors(level: dict) -> set:
    """Cells where an enemy walks back and forth along a corridor one tile wide, two or more in a row: Jani cannot
    slip past it there, so a level must never need them."""
    grid = level["map"]
    walk = set(".oiJ*AaKgGTH")
    tile = lambda r, c: grid[r][c] if 0 <= r < len(grid) and 0 <= c < len(grid[r]) else " "  # noqa: E731
    cells = set()
    for e in level.get("enemies", []):
        r, c = e["r"], e["c"]
        path = [(r, c)]
        for d in e["p"]:
            r, c = r + DIRS[d][0], c + DIRS[d][1]
            path.append((r, c))
        flat = any(DIRS[d][0] == 0 for d in e["p"])
        for r, c in path:
            a, b = ((r - 1, c), (r + 1, c)) if flat else ((r, c - 1), (r, c + 1))
            if tile(*a) not in walk and tile(*b) not in walk:
                cells.add((r, c))
    return {(r, c) for r, c in cells if any((r + dr, c + dc) in cells for dr, dc in DIRS.values())}


def solvable_past_enemies(level: dict) -> bool:
    walls = patrol_corridors(level)
    grid = [list(row) for row in level["map"]]
    for r, c in walls:
        if grid[r][c] not in "oDJ":
            grid[r][c] = "#"
    return solve({**level, "map": ["".join(row) for row in grid]}) is not None
