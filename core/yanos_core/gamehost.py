"""Running a game server as its own project (process), next to the YanOS core.

The core keeps the game's page inside YanOS and stays the only door: it checks who comes (login, access to the game,
the game nickname) and passes the request or WebSocket to the game process with a signed X-YanOS-User header
(nick and avatar included). The game process has its own database and limits; what belongs to YanOS (leaderboards,
achievements, the bell) it sends back to the core through the internal API, signed with the project's key.

Used by projects/<game>/serve.py:  host = GameHost();  host.user(scope) -> user dict;  host.games -> record/player;
host.db -> a small SQLite of the project;  await host.call("games.record", {...});  host.run(app).
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import sqlite3
import threading
import time
from pathlib import Path

import httpx

from .security import USER_HEADER, verify_user

log = logging.getLogger("yanos.gamehost")
CORE = "http://127.0.0.1:7000"
SIGN_HEADER = "x-yanos-sign"


def sign_call(key: bytes, project: str, body: bytes, now: float | None = None) -> str:
    """'<project>.<unix time>.<hmac>' over the body: the core knows the project by name and checks with its key."""
    ts = str(int(now or time.time()))
    mac = hmac.new(key, f"{project}.{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return f"{project}.{ts}.{mac}"


def check_call(key_for, value: str, body: bytes, now: float | None = None, skew: int = 60) -> str | None:
    """The project name when the signature is right and fresh, else None. key_for(project) -> key or None."""
    try:
        project, ts, mac = value.split(".", 2)
        key = key_for(project)
        if not key or abs((now or time.time()) - int(ts)) > skew:
            return None
        good = hmac.new(key, f"{project}.{ts}.".encode() + body, hashlib.sha256).hexdigest()
        return project if hmac.compare_digest(good, mac) else None
    except (AttributeError, ValueError):
        return None


class SmallDB:
    """The project's own SQLite with the same _q() the game code uses."""

    def __init__(self, path: Path, schema: str = ""):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._lock = threading.Lock()
        if schema:
            self._conn.executescript(schema)

    def _q(self, sql: str, args: tuple = ()) -> list:
        with self._lock:
            return self._conn.execute(sql, args).fetchall()


class Games:
    """What a game asks of YanOS games: the player (from the header) and results (sent to the core in the background)."""

    def __init__(self, host: "GameHost", game: str):
        self.host, self.game = host, game
        self.players: dict[int, dict] = {}

    def player(self, uid: int) -> dict | None:
        return self.players.get(uid)

    def record(self, uid: int, game: str, board: str, score: float, level: int, add: bool = False) -> None:
        self.host.later("games.record", {"uid": uid, "game": game, "board": board, "score": score, "level": level, "add": add})


class Auth:
    """current_user() for game code: the user the core signed into the header (nick and avatar go to Games)."""

    def __init__(self, host: "GameHost"):
        self.host = host

    def current_user(self, scope) -> dict | None:
        return self.host.user(scope)


def guard(host: "GameHost"):
    """Route wrapper for game HTTP handlers: the user from the core's signed header, like the core's own guard."""
    from starlette.responses import Response

    def wrap(handler):
        async def h(request):
            u = host.user(request.scope)
            if not u:
                return Response(status_code=401)
            request.state.user, request.state.owner = u, u.get("role") == "owner"
            return await handler(request)
        return h
    return wrap


class GameHost:
    def __init__(self, game: str):
        self.game = game
        self.project = os.environ.get("YANOS_PROJECT", game)
        self.key = bytes.fromhex(os.environ.get("YANOS_USER_KEY", "")) if os.environ.get("YANOS_USER_KEY") else b""
        self.data = Path(os.environ.get("YANOS_DATA_DIR", f"./data-{game}"))
        self.games = Games(self, game)
        self.auth = Auth(self)
        self._queue: asyncio.Queue | None = None
        self._client: httpx.AsyncClient | None = None

    # --- who comes ------------------------------------------------------------------------
    def user(self, scope) -> dict | None:
        headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
        u = verify_user(self.key, headers.get(USER_HEADER.lower(), "")) if self.key else None
        if not u or not u.get("id"):
            return None
        uid = int(u["id"])
        if u.get("nick"):
            self.games.players[uid] = {"nick": u["nick"], "avatar": u.get("avatar", "")}
        return {"tg_id": uid, "first_name": u.get("name", ""), "lang": u.get("lang", "en"), "role": u.get("role", "member")}

    # --- talking to the core ------------------------------------------------------------------
    async def call(self, method: str, args: dict, timeout: float = 5.0) -> dict | None:
        body = json.dumps({"call": method, "args": args}, separators=(",", ":")).encode()
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=timeout)
        try:
            r = await self._client.post(f"{CORE}/_yanos/internal", content=body,
                                        headers={SIGN_HEADER: sign_call(self.key, self.project, body), "content-type": "application/json"})
            return r.json() if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError) as e:
            log.warning("core call %s failed: %s", method, type(e).__name__)
            return None

    def later(self, method: str, args: dict) -> None:
        """Fire and forget (results from the game loop); kept in order, retried a little when the core restarts."""
        if self._queue is None:
            try:
                loop = asyncio.get_running_loop()
            except RuntimeError:
                return
            self._queue = asyncio.Queue(maxsize=5000)
            loop.create_task(self._pump())
        try:
            self._queue.put_nowait((method, args))
        except asyncio.QueueFull:
            log.warning("core queue full: %s dropped", method)

    async def _pump(self) -> None:
        while True:
            method, args = await self._queue.get()
            for attempt in range(3):
                if await self.call(method, args) is not None:
                    break
                await asyncio.sleep(1 + attempt * 2)

    # --- run --------------------------------------------------------------------------------
    def run(self, app) -> None:
        import uvicorn
        logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
        uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "7101")),
                    log_level="warning", ws_max_size=1 << 20, proxy_headers=False)
