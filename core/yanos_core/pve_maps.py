"""Blockpost survival maps: five places that play differently — an abandoned city (long streets, many ways in), a
factory (a hall of machines, catwalks, barrels), a metro station (narrow tunnels, electric rails), a military base
(walls, gates, towers, stashes) and an infected lab (corridors, doors, toxic sludge).

Cells as in blockpost.py ('#' wall, digits heights in 0.5 m, 'c' the base, 'z' where zombies come from), plus floor
kinds for colour and rules: 'r' road, 'g' grass, 'm' metal, 'k' tiles, 'h' rails, 'e' a live rail (hurts players,
burns zombies), 'x' toxic sludge (hurts players), 'v' a car or a crate (1.5 m, drawn as an object).
Props: burning cars, explosive barrels, lamps (a coloured light), doors (zombies break them; people pass), stashes.
"""
from __future__ import annotations

from .blockpost import GameMap, _grid


def _walls(fill, w, h):
    fill(0, h - 1, 0, 0, "#"); fill(0, h - 1, w - 1, w - 1, "#"); fill(0, 0, 0, w - 1, "#"); fill(h - 1, h - 1, 0, w - 1, "#")


def _city():
    """The abandoned city: a grid of streets around a square; burning cars, two open shops with stashes."""
    g, fill = _grid(40, 30, ".")
    _walls(fill, 40, 30)
    fill(8, 10, 1, 38, "r"); fill(19, 21, 1, 38, "r"); fill(1, 28, 11, 13, "r"); fill(1, 28, 26, 28, "r")
    for r0, r1 in ((2, 6), (12, 17), (23, 27)):
        for c0, c1 in ((2, 9), (15, 24), (30, 37)):
            if (r0, c0) != (12, 15):
                fill(r0, r1, c0, c1, "#")
    fill(12, 17, 15, 24, "g"); fill(14, 15, 19, 20, "3"); fill(13, 16, 16, 16, "1"); fill(13, 16, 23, 23, "1")    # the square: a fountain, benches
    fill(13, 16, 17, 22, "c"); fill(14, 15, 19, 20, "3")
    fill(24, 26, 16, 23, "."); fill(23, 23, 19, 20, ".")                                                       # a shop in the south block
    fill(3, 5, 31, 36, "."); fill(6, 6, 33, 34, ".")                                                          # a shop in the north-east
    fill(9, 9, 4, 5, "v"); fill(20, 20, 32, 33, "v"); fill(4, 5, 12, 12, "v"); fill(24, 25, 27, 27, "v"); fill(9, 9, 21, 22, "v")
    fill(1, 1, 11, 13, "z"); fill(28, 28, 26, 28, "z"); fill(8, 10, 1, 1, "z"); fill(19, 21, 38, 38, "z"); fill(1, 1, 26, 28, "z")
    props = [("car", 5.0, 9.5, 0.0), ("car", 33.0, 20.5, 0.0), ("car", 12.5, 5.0, 1.57), ("car", 27.5, 25.0, 1.57), ("car", 22.0, 9.5, 0.0),
             ("barrel", 14.5, 18.5), ("barrel", 25.5, 11.5), ("barrel", 10.5, 18.5), ("barrel", 29.5, 7.5),
             ("lamp", 14.5, 11.5, (1.0, 0.6, 0.25)), ("lamp", 25.5, 18.5, (1.0, 0.6, 0.25)), ("lamp", 10.5, 7.5, (1.0, 0.55, 0.2)), ("lamp", 29.5, 22.5, (1.0, 0.55, 0.2)),
             ("door", 19.5, 23.5), ("door", 20.5, 23.5), ("door", 33.5, 6.5), ("door", 34.5, 6.5),
             ("stash", 18.5, 25.5), ("stash", 32.5, 4.5)]
    atmo = dict(sky=(0.42, 0.3, 0.26), fog=(0.4, 0.3, 0.26), fg=(14, 36), dk=0.8, lr=26, rain=1, night=1)
    pal = dict(floor="#5b5853", road="#3a3a3d", grass="#4d5a3a", low="#6a655c", high="#6f6a62", wall="#4a4744", wall_side="#3d3a38", side="#57524b")
    return g, props, atmo, pal


def _factory():
    """The factory: one great hall of machines and conveyors, a catwalk along the north wall, barrels everywhere."""
    g, fill = _grid(40, 30, "m")
    _walls(fill, 40, 30)
    fill(1, 3, 1, 38, "4"); fill(4, 4, 6, 6, "3"); fill(5, 5, 6, 6, "2"); fill(6, 6, 6, 6, "1")                # the catwalk and its stairs
    fill(4, 4, 33, 33, "3"); fill(5, 5, 33, 33, "2"); fill(6, 6, 33, 33, "1")
    fill(9, 10, 4, 12, "2"); fill(9, 10, 16, 23, "2"); fill(9, 10, 27, 35, "2")                               # conveyors
    fill(14, 17, 5, 8, "4"); fill(14, 17, 31, 34, "4"); fill(20, 22, 12, 15, "3"); fill(20, 22, 24, 27, "3")  # machines
    fill(13, 13, 18, 21, "#"); fill(25, 26, 4, 6, "v"); fill(25, 26, 33, 35, "v")
    fill(15, 19, 17, 22, "c")
    fill(28, 28, 18, 21, "z"); fill(14, 16, 1, 1, "z"); fill(14, 16, 38, 38, "z"); fill(4, 6, 19, 20, "z")
    fill(4, 6, 18, 18, "#"); fill(4, 6, 21, 21, "#")
    fill(27, 27, 1, 18, "#"); fill(27, 27, 21, 38, "#")                                                     # the south wall: in only through the door
    fill(4, 26, 2, 2, "#"); fill(15, 15, 2, 2, "m"); fill(4, 26, 37, 37, "#"); fill(15, 15, 37, 37, "m")
    props = [("barrel", 3.5, 12.5), ("barrel", 36.5, 12.5), ("barrel", 11.5, 18.5), ("barrel", 28.5, 18.5), ("barrel", 9.5, 24.5),
             ("barrel", 30.5, 24.5), ("barrel", 19.5, 11.5), ("barrel", 20.5, 24.5),
             ("lamp", 10.5, 12.5, (1.0, 0.75, 0.35)), ("lamp", 29.5, 12.5, (1.0, 0.75, 0.35)), ("lamp", 19.5, 22.5, (1.0, 0.7, 0.3)), ("lamp", 19.5, 3.5, (1.0, 0.7, 0.3)),
             ("door", 19.5, 27.5), ("door", 20.5, 27.5), ("door", 2.5, 15.5), ("door", 37.5, 15.5),
             ("stash", 3.5, 2.5), ("stash", 36.5, 2.5)]
    atmo = dict(sky=(0.16, 0.15, 0.13), fog=(0.22, 0.2, 0.15), fg=(10, 34), dk=0.55, lr=20, rain=0, night=0)
    pal = dict(floor="#55534d", metal="#4c4f52", low="#5d5a52", high="#6a5a3e", wall="#3e3c38", wall_side="#34322f", side="#5a4a30")
    return g, props, atmo, pal


def _metro():
    """The metro: a platform between two tracks with live rails, tunnels at both ends, a hall upstairs."""
    g, fill = _grid(40, 30, "#")
    fill(2, 6, 8, 31, "k"); fill(7, 8, 12, 13, "k"); fill(7, 8, 26, 27, "k")                                  # the hall and two stairways
    fill(9, 20, 1, 38, "h")
    fill(12, 17, 4, 35, "2"); fill(9, 9, 12, 13, "2"); fill(9, 9, 26, 27, "2"); fill(8, 8, 12, 13, "1"); fill(8, 8, 26, 27, "1")
    fill(10, 11, 12, 13, "2"); fill(10, 11, 26, 27, "2")                                                    # stairs down onto the platform
    fill(10, 10, 1, 11, "e"); fill(10, 10, 14, 25, "e"); fill(10, 10, 28, 38, "e"); fill(19, 19, 1, 38, "e")
    for c in range(7, 34, 5):
        fill(14, 15, c, c, "#")                                                                              # pillars
    fill(13, 16, 17, 22, "c")
    fill(9, 11, 1, 1, "z"); fill(18, 20, 1, 1, "z"); fill(9, 11, 38, 38, "z"); fill(18, 20, 38, 38, "z"); fill(2, 3, 19, 20, "z")
    fill(11, 11, 1, 11, "h"); fill(11, 11, 28, 38, "h"); fill(11, 11, 14, 25, "h")
    fill(11, 11, 4, 6, "1"); fill(11, 11, 33, 35, "1"); fill(18, 18, 4, 6, "1"); fill(18, 18, 33, 35, "1")    # ramps from the tracks
    props = [("lamp", 9.5, 13.5, (0.75, 0.85, 1.0)), ("lamp", 19.5, 16.5, (0.75, 0.85, 1.0)), ("lamp", 29.5, 13.5, (0.75, 0.85, 1.0)), ("lamp", 19.5, 4.5, (0.8, 0.85, 1.0)),
             ("barrel", 5.5, 16.5), ("barrel", 34.5, 13.5), ("barrel", 9.5, 4.5),
             ("door", 12.5, 7.5), ("door", 13.5, 7.5), ("door", 26.5, 7.5), ("door", 27.5, 7.5),
             ("stash", 30.5, 3.5), ("stash", 4.5, 13.5)]
    atmo = dict(sky=(0.04, 0.05, 0.07), fog=(0.06, 0.07, 0.09), fg=(8, 26), dk=0.3, lr=16, rain=0, night=0)
    pal = dict(floor="#43464a", tiles="#5d6164", rails="#35302b", live="#6a5a2a", low="#55595c", high="#62666a", wall="#2b2d30", wall_side="#232528", side="#4a4e52")
    return g, props, atmo, pal


def _base():
    """The military base: a walled compound with two gates, sandbags, bunkers, a watchtower and stashes."""
    g, fill = _grid(40, 30, "g")
    _walls(fill, 40, 30)
    fill(3, 26, 3, 3, "#"); fill(3, 26, 36, 36, "#"); fill(3, 3, 3, 36, "#"); fill(26, 26, 3, 36, "#")       # the inner wall
    fill(3, 3, 18, 21, "."); fill(26, 26, 18, 21, "."); fill(13, 15, 3, 3, ".")                              # two gates and a breach
    fill(4, 25, 4, 35, ".")
    fill(7, 10, 7, 12, "#"); fill(8, 9, 8, 11, "."); fill(10, 10, 9, 10, ".")                                # bunkers
    fill(7, 10, 27, 32, "#"); fill(8, 9, 28, 31, "."); fill(10, 10, 29, 30, ".")
    fill(18, 18, 8, 14, "2"); fill(18, 18, 25, 31, "2"); fill(11, 11, 16, 23, "2")                           # sandbags
    fill(20, 23, 30, 33, "6"); fill(19, 19, 30, 30, "5"); fill(19, 19, 31, 31, "4"); fill(19, 19, 32, 32, "3"); fill(19, 19, 33, 33, "2"); fill(18, 18, 33, 33, "1")   # the tower
    fill(21, 22, 8, 10, "v"); fill(14, 15, 26, 27, "v")
    fill(13, 16, 16, 23, "c")
    fill(1, 1, 18, 21, "z"); fill(28, 28, 18, 21, "z"); fill(13, 15, 1, 1, "z"); fill(1, 2, 37, 38, "z")
    props = [("barrel", 5.5, 5.5), ("barrel", 34.5, 24.5), ("barrel", 15.5, 22.5), ("barrel", 24.5, 6.5),
             ("lamp", 19.5, 12.5, (1.0, 0.95, 0.8)), ("lamp", 9.5, 19.5, (1.0, 0.95, 0.8)), ("lamp", 29.5, 19.5, (1.0, 0.95, 0.8)), ("lamp", 31.5, 21.5, (1.0, 0.9, 0.7)),
             ("door", 18.5, 3.5), ("door", 19.5, 3.5), ("door", 20.5, 3.5), ("door", 21.5, 3.5), ("door", 18.5, 26.5), ("door", 19.5, 26.5), ("door", 20.5, 26.5), ("door", 21.5, 26.5),
             ("stash", 9.5, 8.5), ("stash", 29.5, 8.5), ("stash", 31.5, 21.5)]
    atmo = dict(sky=(0.55, 0.66, 0.74), fog=(0.6, 0.66, 0.68), fg=(32, 50), dk=1.0, lr=1, rain=0, night=1)
    pal = dict(floor="#7c7867", grass="#5d6b46", low="#6f6c5c", high="#7b7462", wall="#6a6857", wall_side="#5a584a", side="#615e50")
    return g, props, atmo, pal


def _lab():
    """The infected lab: corridors and rooms behind doors, toxic sludge, a containment hall in the middle."""
    g, fill = _grid(40, 30, "#")
    fill(13, 16, 1, 38, "k"); fill(1, 28, 18, 21, "k")                                                     # two corridors crossing
    fill(10, 19, 14, 25, "k"); fill(10, 10, 14, 25, "#"); fill(19, 19, 14, 25, "#"); fill(10, 19, 14, 14, "#"); fill(10, 19, 25, 25, "#")
    fill(10, 10, 18, 21, "k"); fill(19, 19, 18, 21, "k"); fill(13, 16, 14, 14, "k"); fill(13, 16, 25, 25, "k")   # the hall's four openings
    for r0, r1, c0, c1, dr, dc in ((3, 9, 3, 13, 10, 8), (3, 9, 26, 36, 10, 31), (20, 26, 3, 13, 19, 8), (20, 26, 26, 36, 19, 31)):
        fill(r0, r1, c0, c1, "k"); fill(min(dr, 12 if dr == 10 else 17), max(dr, 12 if dr == 10 else 17), dc, dc + 1, "k")   # four rooms with doorways
    fill(4, 6, 5, 9, "x"); fill(22, 25, 29, 33, "x"); fill(5, 7, 30, 33, "x"); fill(21, 23, 5, 7, "x")        # sludge
    fill(11, 11, 16, 16, "3"); fill(18, 18, 23, 23, "3"); fill(12, 12, 23, 23, "3"); fill(17, 17, 16, 16, "3")
    fill(13, 16, 17, 22, "c")
    fill(13, 16, 1, 1, "z"); fill(13, 16, 38, 38, "z"); fill(1, 1, 18, 21, "z"); fill(28, 28, 18, 21, "z")
    props = [("lamp", 19.5, 14.5, (0.5, 1.0, 0.4)), ("lamp", 8.5, 6.5, (0.45, 1.0, 0.3)), ("lamp", 31.5, 23.5, (0.45, 1.0, 0.3)), ("lamp", 31.5, 6.5, (0.5, 0.9, 1.0)),
             ("lamp", 8.5, 23.5, (0.5, 0.9, 1.0)),
             ("barrel", 11.5, 4.5), ("barrel", 27.5, 25.5), ("barrel", 4.5, 25.5),
             ("door", 8.5, 10.5), ("door", 9.5, 10.5), ("door", 31.5, 10.5), ("door", 32.5, 10.5), ("door", 8.5, 19.5), ("door", 9.5, 19.5), ("door", 31.5, 19.5), ("door", 32.5, 19.5),
             ("stash", 12.5, 3.5), ("stash", 35.5, 25.5), ("stash", 4.5, 8.5)]
    atmo = dict(sky=(0.03, 0.07, 0.03), fog=(0.06, 0.14, 0.05), fg=(8, 28), dk=0.42, lr=18, rain=0, night=0, flicker=1)
    pal = dict(floor="#4f5a4f", tiles="#6f7a70", sludge="#3f8a1a", low="#5a665a", high="#6b776b", wall="#2f3a32", wall_side="#27302a", side="#4f5b50")
    return g, props, atmo, pal


def build() -> dict[str, GameMap]:
    out = {}
    for key, fn in (("city", _city), ("factory", _factory), ("metro", _metro), ("base", _base), ("lab", _lab)):
        g, props, atmo, pal = fn()
        m = GameMap(key, ["".join(r) for r in g])
        m.props = [{"id": i + 1, "k": p[0], "x": p[1], "z": p[2], **({"yaw": p[3]} if p[0] == "car" else {"col": list(p[3])} if p[0] == "lamp" else {})}
                   for i, p in enumerate(props)]
        m.atmo, m.pal = atmo, pal
        out[key] = m
    return out
