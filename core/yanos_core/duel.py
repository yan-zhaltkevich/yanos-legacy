"""Shadow Duel online: the server only brings players together and passes messages.

Quick match (1 vs 1 or 2 vs 2) or a private room by a 4-letter code for friends. The first player of a room is the host:
the page of the host runs the fight and sends its state about 20 times a second; the others send their buttons. Nothing
heavy runs on the Pi — a room is a list of sockets. When the host leaves, the room ends.
"""
from __future__ import annotations

import asyncio
import json
import secrets
import time

from starlette.routing import WebSocketRoute
from starlette.websockets import WebSocket, WebSocketDisconnect

from .auth import origin_ok

SIZES = {"1v1": 2, "2v2": 4}
CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ"


class DuelRoom:
    def __init__(self, mode: str, code: str = ""):
        self.mode, self.code = mode, code
        self.slots: list[dict | None] = [None] * SIZES[mode]
        self.started = False
        self.created = time.monotonic()

    @property
    def free(self) -> int:
        return sum(1 for s in self.slots if s is None)

    def send(self, slot: int, obj) -> None:
        s = self.slots[slot] if 0 <= slot < len(self.slots) else None
        if s:
            try:
                s["q"].put_nowait(json.dumps(obj, separators=(",", ":")))
            except asyncio.QueueFull:
                pass

    def all(self, obj, but: int = -1) -> None:
        for i in range(len(self.slots)):
            if i != but:
                self.send(i, obj)

    def roster(self) -> list:
        return [{"slot": i, "nick": s["nick"], "avatar": s["avatar"], "pick": s.get("pick")} if s else None for i, s in enumerate(self.slots)]


class Duel:
    def __init__(self, auth, can_use, games):
        self.auth, self.can_use, self.games = auth, can_use, games
        self.remote = None              # async (ws, user, player) -> handled: the game's own process (gamehost.py)
        self.waiting: dict[str, list[DuelRoom]] = {m: [] for m in SIZES}
        self.private: dict[str, DuelRoom] = {}

    def routes(self) -> list:
        return [WebSocketRoute("/api/duel/ws", self.ws)]

    def _room(self, mode: str, code: str, create: bool) -> DuelRoom | None:
        if code:
            r = self.private.get(code)
            return r if r and r.free and not r.started else None
        if create:
            while True:
                c = "".join(secrets.choice(CODE_ABC) for _ in range(4))
                if c not in self.private:
                    break
            r = DuelRoom(mode, c)
            self.private[c] = r
            return r
        self.waiting[mode] = [r for r in self.waiting[mode] if r.free and not r.started]
        if self.waiting[mode]:
            return self.waiting[mode][0]
        r = DuelRoom(mode)
        self.waiting[mode].append(r)
        return r

    async def ws(self, ws: WebSocket) -> None:
        user = self.auth.current_user(ws.scope)
        if not user or not origin_ok(ws) or user.get("_audit_by"):
            await ws.close(code=4403)
            return
        player = self.games.player(user["tg_id"])
        if self.remote and player and self.can_use(user["tg_id"], user) and await self.remote(ws, user, player):
            return
        await ws.accept()
        if not self.can_use(user["tg_id"], user) or not player:
            await ws.close(code=4404 if player else 4402)
            return
        q = ws.query_params
        mode = q.get("mode") if q.get("mode") in SIZES else "1v1"
        code = str(q.get("code") or "").upper()[:4]
        room = self._room(mode, code, q.get("create") == "1")
        if not room:
            await ws.send_text(json.dumps({"t": "nocode"}))
            await ws.close()
            return
        slot = room.slots.index(None)
        me = {"ws": ws, "uid": user["tg_id"], "nick": player["nick"], "avatar": player["avatar"], "q": asyncio.Queue(maxsize=120), "pick": None}
        room.slots[slot] = me
        await ws.send_text(json.dumps({"t": "hello", "slot": slot, "mode": room.mode, "code": room.code, "host": slot == 0}))
        room.all({"t": "roster", "r": room.roster()})
        if not room.free:
            room.started = True
            if room in self.waiting.get(room.mode, []):
                self.waiting[room.mode].remove(room)
            room.all({"t": "start", "r": room.roster()})

        async def writer():
            while True:
                await ws.send_text(await me["q"].get())
        out = asyncio.create_task(writer())
        budget, window = 0, time.monotonic()
        try:
            while True:
                raw = await ws.receive_text()
                now = time.monotonic()
                if now - window > 1:
                    budget, window = 0, now
                budget += 1
                if budget > 90 or len(raw) > 6000:
                    continue
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(m, dict):
                    continue
                k = m.get("t")
                if k == "state" and slot == 0:              # only the host sends the fight
                    room.all(m, but=0)
                elif k == "in":                             # buttons of a guest go to the host
                    room.send(0, {"t": "in", "s": slot, "k": m.get("k")})
                elif k == "pick":
                    me["pick"] = {"w": str(m.get("w") or "")[:12], "skin": str(m.get("skin") or "")[:12]}
                    room.all({"t": "roster", "r": room.roster()})
                elif k == "end" and slot == 0:              # the host reports the winners once
                    room.all(m, but=0)
                    for i, s in enumerate(room.slots):
                        if s and i in (m.get("winners") or []):
                            try:
                                self.games.record(s["uid"], "shadow", "wins", 1, 1, add=True)
                            except Exception:  # noqa: BLE001
                                pass
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            out.cancel()
            room.slots[slot] = None
            if slot == 0:
                room.all({"t": "closed"})
            else:
                room.all({"t": "left", "s": slot, "r": room.roster()})
            if not any(room.slots):
                self.private.pop(room.code, None)
                if room in self.waiting.get(room.mode, []):
                    self.waiting[room.mode].remove(room)
