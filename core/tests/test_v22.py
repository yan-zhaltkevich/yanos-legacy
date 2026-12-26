"""Jani in the Magic Forest: every level can be finished, enemies walk on the floor, results reach the board."""
import jani_rules as J
from test_v8 import A, login, yan  # noqa: F401  (fixture)


def test_every_level_can_be_finished():
    levels = J.levels()
    assert len(levels) == 24
    for n, lv in enumerate(levels, 1):
        assert len({len(r) for r in lv["map"]}) == 1, f"level {n}: rows of different length"
        assert sum(r.count("J") for r in lv["map"]) == 1 and sum(r.count("D") for r in lv["map"]) == 1, n
        assert sum(r.count("T") for r in lv["map"]) in (0, 2), n
        assert J.solve(lv), f"level {n} can not be finished"
        assert not J.enemy_ok(lv), (n, J.enemy_ok(lv))


def test_jani_score_goes_to_the_board(yan):
    app, c = yan
    app.db.touch_user({"id": A, "first_name": "U"}, status="approved")
    app.db.set_access("jani", [("all", 0)])
    h = login(app, A)
    c.put("/api/games/me", headers=h, json={"nick": "Forest Kid"})
    assert c.post("/api/games/jani/score", headers=h, json={"board": "main", "score": 3200, "level": 2}).status_code == 200
    assert c.post("/api/games/jani/score", headers=h, json={"board": "main", "score": 10**9, "level": 2}).status_code == 400
    assert c.get("/api/games/jani/top?board=main", headers=h).json()["top"][0]["score"] == 3200


def test_wind_levels_never_trap_jani():
    """Heaven's shore: wherever the wind carries Jani, the level can still be finished (4.3 once trapped Jani for good)."""
    levels = J.levels()
    for n in range(18, 24):
        assert not J.dead_ends(levels[n]), f"level 4.{n - 17} has a dead end"


def test_no_enemy_blocks_the_only_way():
    """An enemy pacing a one-tile corridor cannot be passed: no level may need that corridor (4.3 and 4.6 once did)."""
    for n, level in enumerate(J.levels()):
        assert J.solvable_past_enemies(level), f"level {n // 6 + 1}.{n % 6 + 1}: an enemy blocks the only way"
