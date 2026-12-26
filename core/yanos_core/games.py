"""Games: one player name for every game, leaderboards, levels and the Game Center feed.

In games nobody is shown by their Telegram name or YanOS ID: the first time someone opens a game they choose a nickname
(unique, any letters), and leaderboards and the Game Center show only nicknames. Built-in games send their results
here; each game has a sanity limit, so an impossible score is refused.
"""
from __future__ import annotations

import re
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

NICK_RE = re.compile(r"^[\w .\-]{3,20}$", re.UNICODE)
AVATARS = ("🦊", "🐼", "🐯", "🦁", "🐸", "🐙", "🦄", "🐲", "🦉", "🐺", "🐧", "🐨", "🐵", "🦖", "🐝", "🐬", "👾", "🤖", "🎃", "⭐")
# game -> (title key, the biggest believable score, whether a lower score is better)
GAMES = {
    "spider": ("app.spider.title", 1500, False),
    "match3": ("app.match3.title", 10_000_000, False),
    "jani": ("app.jani.title", 400_000, False),
    "blockpost": ("app.blockpost.title", 100_000, False),
    "shadow": ("app.shadow.title", 100_000, False),
    "realms": ("app.realms.title", 100_000, False),
}
ACTIVE = 10 * 60      # "playing now": a result or a ping in the last 10 minutes
VOXEL_RE = re.compile(r"^v:[0-7](-[0-7]){5}$")      # a voxel avatar: skin-hair-hair colour-eyes-hat-background
# achievements: id -> (game, points, test(board, best, level)); "" game = across games
ACHIEVEMENTS = {
    "spider_win": ("spider", 10, lambda b, s, lv: s > 0),
    "spider_4": ("spider", 50, lambda b, s, lv: b == "s4" and s > 0),
    "m3_10": ("match3", 10, lambda b, s, lv: lv >= 10),
    "m3_30": ("match3", 25, lambda b, s, lv: lv >= 30),
    "m3_60": ("match3", 50, lambda b, s, lv: lv >= 60),
    "jani_w1": ("jani", 10, lambda b, s, lv: lv >= 7),
    "jani_w3": ("jani", 25, lambda b, s, lv: lv >= 19),
    "jani_all": ("jani", 50, lambda b, s, lv: lv >= 24 and s > 0),
    "bp_kills10": ("blockpost", 25, lambda b, s, lv: b == "kills" and s >= 10),
    "bp_win": ("blockpost", 10, lambda b, s, lv: b == "wins" and s >= 1),
    "bp_wave5": ("blockpost", 10, lambda b, s, lv: b == "survival" and s >= 5),
    "bp_wave10": ("blockpost", 25, lambda b, s, lv: b == "survival" and s >= 10),
    "bp_wave20": ("blockpost", 50, lambda b, s, lv: b == "survival" and s >= 20),
    "bp_final": ("blockpost", 100, lambda b, s, lv: b == "final" and s >= 1),
    "bp_boss1": ("blockpost", 15, lambda b, s, lv: b == "bosses" and s >= 1),
    "bp_boss10": ("blockpost", 50, lambda b, s, lv: b == "bosses" and s >= 10),
    "bp_colossus": ("blockpost", 40, lambda b, s, lv: b == "boss_colossus" and s >= 1),
    "bp_zk1000": ("blockpost", 30, lambda b, s, lv: b == "zkills" and s >= 1000),
    "bp_revive10": ("blockpost", 25, lambda b, s, lv: b == "revives" and s >= 10),
    "bp_legend": ("blockpost", 20, lambda b, s, lv: b == "legend" and s >= 1),
    "bp_lvl10": ("blockpost", 30, lambda b, s, lv: b == "pve_level" and s >= 10),
    "bp_lvl30": ("blockpost", 75, lambda b, s, lv: b == "pve_level" and s >= 30),
    "shadow_5": ("shadow", 10, lambda b, s, lv: b == "ladder" and lv >= 5),
    "shadow_10": ("shadow", 50, lambda b, s, lv: b == "ladder" and lv >= 11),
    "shadow_win": ("shadow", 25, lambda b, s, lv: b == "wins" and s >= 1),
    "realms_win": ("realms", 25, lambda b, s, lv: b == "wins" and s >= 1),
    "realms_5": ("realms", 50, lambda b, s, lv: b == "wins" and s >= 5),
    "explorer": ("", 15, None),               # three different games played
}
# Every game in YanOS, also one made by another developer (a ZIP or a game with its own server), earns these from the
# time spent in it, which YanOS measures itself: stored as "g:<app>:<kind>", nothing for the developer to do.
GENERIC = {"first": (5, lambda secs, days: secs >= 60), "hour": (15, lambda secs, days: secs >= 3600),
           "days5": (20, lambda secs, days: days >= 5)}


def ach_points(aid: str) -> int:
    if aid.startswith("g:"):
        return GENERIC.get(aid.rsplit(":", 1)[-1], (0,))[0]
    return ACHIEVEMENTS[aid][1] if aid in ACHIEVEMENTS else 0


class Games:
    def __init__(self, db, can_use, game_apps=None):
        self.db, self.can_use = db, can_use
        self.game_apps = game_apps or (lambda: [])      # ids of the other games in the catalogue (ZIP and project games)

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/games/me", self.me), Route("/api/games/me", self.set_me, methods=["PUT"]),
            Route("/api/games/center", self.center),
            Route("/api/games/achievements", self.achievements), Route("/api/games/rating", self.rating),
            Route("/api/games/{game}/score", self.score, methods=["POST"]),
            Route("/api/games/{game}/ping", self.ping, methods=["POST"]),
            Route("/api/games/{game}/top", self.top),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def player(self, uid: int) -> dict | None:
        rows = self._q("SELECT nick, avatar, created_at FROM game_players WHERE tg_id=?", (uid,))
        return dict(rows[0]) if rows else None

    # --- the player ----------------------------------------------------------------------------
    async def me(self, request: Request) -> Response:
        uid = self._uid(request)
        p = self.player(uid)
        stats = [{"game": r["game"], "board": r["board"], "best": r["best"], "plays": r["plays"], "level": r["level"], "last": r["last"]}
                 for r in self._q("SELECT * FROM game_scores WHERE tg_id=? ORDER BY last DESC", (uid,))]
        return JSONResponse({"player": p, "avatars": AVATARS, "stats": stats})

    async def set_me(self, request: Request) -> Response:
        uid, b = self._uid(request), await request.json()
        nick = re.sub(r"\s+", " ", str(b.get("nick") or "")).strip()
        av = str(b.get("avatar") or "")
        avatar = av if av in AVATARS or VOXEL_RE.match(av) else AVATARS[uid % len(AVATARS)]
        if not NICK_RE.match(nick) or nick.isdigit():
            return JSONResponse({"error": "bad_nick"}, status_code=400)
        taken = self._q("SELECT tg_id FROM game_players WHERE nick=? COLLATE NOCASE AND tg_id!=?", (nick, uid))
        if taken:
            return JSONResponse({"error": "taken"}, status_code=409)
        now = int(time.time())
        self._q("INSERT INTO game_players(tg_id, nick, avatar, created_at, updated_at) VALUES (?,?,?,?,?) "
                "ON CONFLICT(tg_id) DO UPDATE SET nick=excluded.nick, avatar=excluded.avatar, updated_at=excluded.updated_at", (uid, nick, avatar, now, now))
        return await self.me(request)

    # --- results -------------------------------------------------------------------------------
    def _game(self, request: Request):
        game = request.path_params["game"]
        return game if game in GAMES and self.can_use(request, game) else None

    async def score(self, request: Request) -> Response:
        """A finished game: the best result per board (level / difficulty), how many plays, the reached level."""
        game, uid = self._game(request), self._uid(request)
        if not game:
            return Response(status_code=404)
        if not self.player(uid):
            return JSONResponse({"error": "no_nick"}, status_code=409)
        b = await request.json()
        board = re.sub(r"[^\w-]", "", str(b.get("board") or "main"))[:24] or "main"
        try:
            score, level = float(b.get("score") or 0), max(0, min(int(b.get("level") or 0), 10_000))
        except (TypeError, ValueError):
            return Response(status_code=400)
        _, cap, lower = GAMES[game]
        if not 0 <= score <= cap:
            return JSONResponse({"error": "impossible"}, status_code=400)
        now = int(time.time())
        old = self._q("SELECT best, level FROM game_scores WHERE game=? AND board=? AND tg_id=?", (game, board, uid))
        record = not old or (score < old[0][0] if lower else score > old[0][0])
        self._q("INSERT INTO game_scores(game, board, tg_id, best, plays, level, last) VALUES (?,?,?,?,1,?,?) "
                "ON CONFLICT(game, board, tg_id) DO UPDATE SET best=CASE WHEN ? THEN excluded.best ELSE best END, plays=plays+1, "
                "level=MAX(level, excluded.level), last=excluded.last", (game, board, uid, score, level, now, int(record)))
        if record and old:
            self._event(uid, game, "record", board, score)
        if old and level > old[0][1] and level % 5 == 0:
            self._event(uid, game, "level", board, level)
        best = score if record else old[0][0]
        rank = self._q("SELECT COUNT(*) FROM game_scores WHERE game=? AND board=? AND " + ("best<?" if lower else "best>?"), (game, board, best))[0][0] + 1
        lv = self._q("SELECT level FROM game_scores WHERE game=? AND board=? AND tg_id=?", (game, board, uid))[0][0]
        return JSONResponse({"ok": True, "record": record, "rank": rank, "achievements": self.unlock(uid, game, board, best, lv)})

    def record(self, uid: int, game: str, board: str, score: float, level: int, add: bool = False) -> None:
        """A result from a game run by the server itself (Blockpost): the best one, or a running total with add=True."""
        if not self.player(uid):
            return
        now = int(time.time())
        self._q("INSERT INTO game_scores(game, board, tg_id, best, plays, level, last) VALUES (?,?,?,?,1,?,?) "
                "ON CONFLICT(game, board, tg_id) DO UPDATE SET best=" + ("best+excluded.best" if add else "MAX(best, excluded.best)") +
                ", plays=plays+1, level=MAX(level, excluded.level), last=excluded.last", (game, board, uid, score, level, now))
        row = self._q("SELECT best, level FROM game_scores WHERE game=? AND board=? AND tg_id=?", (game, board, uid))
        if row:
            self.unlock(uid, game, board, row[0][0], row[0][1])

    def unlock(self, uid: int, game: str, board: str, best: float, level: int) -> list[str]:
        """Check the achievements of one result; new ones are stored, announced in the feed and returned."""
        new = []
        for aid, (g, _, test) in ACHIEVEMENTS.items():
            if g == game and test and test(board, best, level):
                new.append(aid)
        if self._q("SELECT COUNT(DISTINCT game) FROM game_scores WHERE tg_id=?", (uid,))[0][0] >= 3:
            new.append("explorer")
        got = {r[0] for r in self._q("SELECT ach FROM game_achievements WHERE tg_id=?", (uid,))}
        new = [a for a in new if a not in got]
        now = int(time.time())
        for a in new:
            self._q("INSERT OR IGNORE INTO game_achievements(tg_id, ach, ts) VALUES (?,?,?)", (uid, a, now))
            self._event(uid, ACHIEVEMENTS[a][0] or game, "ach", a, ACHIEVEMENTS[a][1])
        return new

    def play_time(self, uid: int) -> dict:
        """Time in every app of this person: seconds, days and the last day (YanOS counts it while an app is open)."""
        return {r[0]: {"seconds": r[1] or 0, "days": r[2], "last": r[3]}
                for r in self._q("SELECT app, SUM(seconds), COUNT(DISTINCT day), MAX(day) FROM app_time WHERE tg_id=? GROUP BY app", (uid,))}

    def unlock_generic(self, uid: int, times: dict) -> None:
        got = {r[0] for r in self._q("SELECT ach FROM game_achievements WHERE tg_id=? AND ach LIKE 'g:%'", (uid,))}
        now = int(time.time())
        for app in self.game_apps():
            t = times.get(app)
            for kind, (pts, test) in GENERIC.items():
                aid = f"g:{app}:{kind}"
                if t and aid not in got and test(t["seconds"], t["days"]):
                    self._q("INSERT OR IGNORE INTO game_achievements(tg_id, ach, ts) VALUES (?,?,?)", (uid, aid, now))
                    self._event(uid, app, "ach", aid, pts)

    async def achievements(self, request: Request) -> Response:
        uid = self._uid(request)
        self.unlock_generic(uid, self.play_time(uid))
        got = {r["ach"]: r["ts"] for r in self._q("SELECT ach, ts FROM game_achievements WHERE tg_id=?", (uid,))}
        out = [{"id": a, "game": g, "points": p, "got": got.get(a, 0)} for a, (g, p, _) in ACHIEVEMENTS.items()]
        out += [{"id": f"g:{app}:{k}", "game": app, "kind": k, "points": p, "got": got.get(f"g:{app}:{k}", 0)}
                for app in self.game_apps() for k, (p, _) in GENERIC.items()]
        return JSONResponse({"list": out, "points": sum(ach_points(a) for a in got)})

    async def rating(self, request: Request) -> Response:
        """The overall rating: points of achievements, then how much one plays."""
        uid = self._uid(request)
        rows = self._q("SELECT p.tg_id, p.nick, p.avatar, GROUP_CONCAT(a.ach) AS achs, (SELECT COALESCE(SUM(plays), 0) FROM game_scores s WHERE s.tg_id=p.tg_id) AS plays "
                       "FROM game_players p LEFT JOIN game_achievements a ON a.tg_id=p.tg_id GROUP BY p.tg_id")
        out = []
        for r in rows:
            score = sum(ach_points(a) for a in (r["achs"] or "").split(",") if a)
            out.append({"nick": r["nick"], "avatar": r["avatar"], "score": score, "n": len([a for a in (r["achs"] or "").split(",") if a]),
                        "plays": r["plays"], "me": r["tg_id"] == uid})
        out.sort(key=lambda x: (-x["score"], -x["plays"], x["nick"].lower()))
        mine = next((i + 1 for i, x in enumerate(out) if x["me"]), None)
        return JSONResponse({"top": out[:50], "my_rank": mine})

    def _event(self, uid: int, game: str, kind: str, board: str, value: float) -> None:
        self._q("INSERT INTO game_events(tg_id, game, kind, board, value, ts) VALUES (?,?,?,?,?,?)", (uid, game, kind, board, value, int(time.time())))
        self._q("DELETE FROM game_events WHERE id NOT IN (SELECT id FROM game_events ORDER BY id DESC LIMIT 300)")

    async def ping(self, request: Request) -> Response:
        """The game is open (for "playing now"): once a minute at most from the app."""
        game, uid = self._game(request), self._uid(request)
        if not game or not self.player(uid):
            return Response(status_code=204)
        self._q("INSERT INTO game_presence(tg_id, game, ts) VALUES (?,?,?) ON CONFLICT(tg_id) DO UPDATE SET game=excluded.game, ts=excluded.ts", (uid, game, int(time.time())))
        return Response(status_code=204)

    async def top(self, request: Request) -> Response:
        game, uid = request.path_params["game"], self._uid(request)
        if game not in GAMES:
            return Response(status_code=404)
        board = re.sub(r"[^\w-]", "", str(request.query_params.get("board") or "main"))[:24]
        lower = GAMES[game][2]
        rows = self._q("SELECT s.tg_id, s.best, s.level, p.nick, p.avatar FROM game_scores s JOIN game_players p ON p.tg_id=s.tg_id "
                       f"WHERE s.game=? AND s.board=? ORDER BY s.best {'ASC' if lower else 'DESC'}, s.last ASC LIMIT 50", (game, board))
        out = [{"nick": r["nick"], "avatar": r["avatar"], "score": r["best"], "level": r["level"], "me": r["tg_id"] == uid} for r in rows]
        return JSONResponse({"top": out})

    # --- the Game Center -------------------------------------------------------------------------
    async def center(self, request: Request) -> Response:
        uid, now = self._uid(request), int(time.time())
        games = []
        for g, (key, _, lower) in GAMES.items():
            players = self._q("SELECT COUNT(DISTINCT tg_id) FROM game_scores WHERE game=?", (g,))[0][0]
            now_n = self._q("SELECT COUNT(*) FROM game_presence WHERE game=? AND ts>?", (g, now - ACTIVE))[0][0]
            mine = self._q("SELECT board, best, plays, level FROM game_scores WHERE game=? AND tg_id=?", (g, uid))
            games.append({"id": g, "players": players, "now": now_n, "available": self.can_use(request, g),
                          "mine": [{"board": r["board"], "best": r["best"], "plays": r["plays"], "level": r["level"]} for r in mine]})
        feed = [{"nick": r["nick"], "avatar": r["avatar"], "game": r["game"], "kind": r["kind"], "board": r["board"], "value": r["value"], "ts": r["ts"]}
                for r in self._q("SELECT e.*, p.nick, p.avatar FROM game_events e JOIN game_players p ON p.tg_id=e.tg_id ORDER BY e.id DESC LIMIT 30")]
        playing = [{"nick": r["nick"], "avatar": r["avatar"], "game": r["game"]}
                   for r in self._q("SELECT p.nick, p.avatar, g.game FROM game_presence g JOIN game_players p ON p.tg_id=g.tg_id WHERE g.ts>? ORDER BY g.ts DESC LIMIT 30", (now - ACTIVE,))]
        return JSONResponse({"games": games, "feed": feed, "playing": playing, "player": self.player(uid), "time": self.play_time(uid)})
