"""Calendar invitations: the author of an event invites people they share a chat with; each guest answers
Going / Maybe / Not going. An accepted event is copied into the guest's own calendar (documents calendar/events,
id "inv-<invite>"), so it shows up and reminds like any other event; the author's changes update those copies.

What a guest gets is always read from the author's stored event (never from the request), and only people who share
a chat with the author and may use Calendar can be invited.
"""
from __future__ import annotations

import json
import re
import secrets
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .fmt import esc

FIELDS = ("title", "date", "time", "end", "location", "notes", "repeat", "until", "color", "remind", "remind_at")
STATUSES = ("yes", "maybe", "no")
MAX_GUESTS = 50


class Invites:
    def __init__(self, db, bot, chat, can_use):
        self.db, self.bot, self.chat, self.can_use = db, bot, chat, can_use

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/calendar/invites", self.mine),
            Route("/api/calendar/invites/{id}", self.answer, methods=["POST"]),
            Route("/api/calendar/invite/{event}", self.guests),
            Route("/api/calendar/invite/{event}", self.send, methods=["POST"]),
            Route("/api/calendar/invite/{event}", self.cancel, methods=["DELETE"]),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _calendar_user(self, tg: int) -> bool:
        return self.db.can_use("calendar", tg) or self.db.entitled(tg, "calendar") or tg == self.chat_owner()

    def chat_owner(self) -> int:
        return getattr(self.bot.cfg, "owner_id", 0)

    def _event(self, owner: int, event_id: str) -> dict | None:
        row = self.db.doc("calendar", owner, "events", event_id)
        if not row:
            return None
        data = json.loads(row["data"])
        if data.get("invite"):
            return None
        ev = {k: data.get(k) for k in FIELDS if data.get(k) not in (None, "")}
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(ev.get("color") or "")):
            ev.pop("color", None)                        # a colour goes into the guest's page style: only #rrggbb
        return ev

    def _when(self, ev: dict, lang: str) -> str:
        return " ".join(x for x in (ev.get("date", ""), ev.get("time", "") + ("–" + ev["end"] if ev.get("end") else "")) if x).strip()

    def _copy(self, inv: dict, owner_name: str) -> None:
        """The guest's own copy of an accepted event (read-only, reminds like the guest's events)."""
        data = {**json.loads(inv["data"]), "invite": inv["id"], "from": owner_name, "going": inv["status"]}
        self.db.put_doc("calendar", inv["guest"], "events", f"inv-{inv['id']}", json.dumps(data, ensure_ascii=False))

    def _uncopy(self, inv: dict) -> None:
        self.db.delete_doc("calendar", inv["guest"], "events", f"inv-{inv['id']}")

    async def _tell(self, tg: int, key: str, **kw) -> None:
        user = self.db.get_user(tg)
        if not user or not self.bot.enabled:
            return
        lang = i18n.user_lang(user)
        await self.bot.notify_user(tg, i18n.t(key, lang, **{k: esc(str(v)) for k, v in kw.items()}), title=str(kw.get("title", ""))[:60],
                                   url="/#/a/calendar", reply_markup=self.bot.open_button(lang))

    # --- the author ------------------------------------------------------------------------
    async def send(self, request: Request) -> Response:
        """Set the guest list of one of my events (new guests are invited, removed ones lose the event)."""
        uid, event_id = self._uid(request), request.path_params["event"]
        if not self.can_use(request, "calendar"):
            return Response(status_code=404)
        ev = self._event(uid, event_id)
        if not ev:
            return Response(status_code=404)
        want = []
        for g in ((await request.json()).get("guests") or [])[:MAX_GUESTS]:
            if str(g).isdigit() and int(g) != uid and self.chat.together(uid, int(g)) and self._calendar_user(int(g)):
                want.append(int(g))
        now, name, data = int(time.time()), self.chat._name(uid), json.dumps(ev, ensure_ascii=False)
        have = {r["guest"]: dict(r) for r in self._q("SELECT * FROM cal_invites WHERE owner=? AND event=?", (uid, event_id))}
        for g, inv in have.items():
            if g not in want:
                self._uncopy(inv)
                self._q("DELETE FROM cal_invites WHERE id=?", (inv["id"],))
                continue
            old = json.loads(inv["data"])
            if inv["data"] != data:
                self._q("UPDATE cal_invites SET data=?, updated_at=? WHERE id=?", (data, now, inv["id"]))
                inv["data"] = data
                if inv["status"] in ("yes", "maybe"):
                    self._copy(inv, name)
                if inv["status"] != "no" and (old.get("date"), old.get("time")) != (ev.get("date"), ev.get("time")):
                    await self._tell(g, "bot.cal_changed", name=name, title=ev.get("title", ""), when=self._when(ev, ""))
        for g in want:
            if g in have:
                continue
            self._q("INSERT INTO cal_invites(id, owner, event, guest, status, data, created_at, updated_at) VALUES (?,?,?,?, 'pending', ?,?,?)",
                    (secrets.token_urlsafe(9), uid, event_id, g, data, now, now))
            await self._tell(g, "bot.cal_invite", name=name, title=ev.get("title", ""), when=self._when(ev, ""))
            if getattr(self, "notify", None):
                self.notify(g, "cal_invite", {"name": name, "title": ev.get("title", ""), "when": self._when(ev, "")}, "/#/a/calendar")
        return await self.guests(request)

    async def guests(self, request: Request) -> Response:
        uid, event_id = self._uid(request), request.path_params["event"]
        rows = self._q("SELECT guest, status FROM cal_invites WHERE owner=? AND event=? ORDER BY created_at", (uid, event_id))
        return JSONResponse({"guests": [{"tg_id": r["guest"], "name": self.chat._name(r["guest"]), "status": r["status"],
                                         "pres": self.chat.presence(r["guest"])} for r in rows]})

    async def cancel(self, request: Request) -> Response:
        """The author deleted the event: every guest loses it (those who had not declined are told)."""
        uid, event_id = self._uid(request), request.path_params["event"]
        rows = [dict(r) for r in self._q("SELECT * FROM cal_invites WHERE owner=? AND event=?", (uid, event_id))]
        name = self.chat._name(uid)
        for inv in rows:
            self._uncopy(inv)
            if inv["status"] != "no":
                await self._tell(inv["guest"], "bot.cal_cancelled", name=name, title=json.loads(inv["data"]).get("title", ""))
        self._q("DELETE FROM cal_invites WHERE owner=? AND event=?", (uid, event_id))
        return JSONResponse({"ok": True, "n": len(rows)})

    # --- the guest -------------------------------------------------------------------------
    async def mine(self, request: Request) -> Response:
        uid = self._uid(request)
        if not self.can_use(request, "calendar"):
            return Response(status_code=404)
        rows = self._q("SELECT * FROM cal_invites WHERE guest=? ORDER BY created_at DESC LIMIT 100", (uid,))
        return JSONResponse({"invites": [{"id": r["id"], "from": self.chat._name(r["owner"]), "from_tg": r["owner"], "status": r["status"],
                                          "event": json.loads(r["data"]), "at": r["created_at"]} for r in rows]})

    async def answer(self, request: Request) -> Response:
        uid = self._uid(request)
        rows = self._q("SELECT * FROM cal_invites WHERE id=? AND guest=?", (request.path_params["id"], uid))
        status = (await request.json()).get("status")
        if not rows or status not in STATUSES or not self.can_use(request, "calendar"):
            return Response(status_code=404 if not rows else 400)
        inv = dict(rows[0])
        changed = inv["status"] != status
        self._q("UPDATE cal_invites SET status=?, updated_at=? WHERE id=?", (status, int(time.time()), inv["id"]))
        inv["status"] = status
        if status == "no":
            self._uncopy(inv)
        else:
            self._copy(inv, self.chat._name(inv["owner"]))
        if changed:
            await self._tell(inv["owner"], f"bot.cal_{status}", name=self.chat._name(uid), title=json.loads(inv["data"]).get("title", ""))
        return JSONResponse({"ok": True})
