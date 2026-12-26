"""Companies ("My company"): a space of its own inside YanOS for a team.

Only someone with the "business" subscription (the store's Business tab) can create a company; extra modules are
separate subscriptions of the owner ("biz_time" — time tracking of the team). Members get the company's chats, calendar
and their company job in Work for as long as they are members; nothing of it is in their personal space, and when they
are removed they simply keep their normal account. There is no public list of companies.

Company calendar events are documents app "org", owner = -<company id>, collection "events" (only through this API).
Time tracking reads the members' own Work shifts of their company job (job id "org-<id>").
"""
from __future__ import annotations

import datetime as dt
import json
import re
import secrets
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .fmt import esc

ROLES = ("owner", "admin", "member")
MAX_INVITE_USES = 50
MAX_MEMBERS = 300
LOGO_LIMIT = 300 * 1024
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
EVENT_FIELDS = ("title", "date", "time", "end", "location", "notes", "color", "repeat", "until")


class Org:
    def __init__(self, db, bot, chat, cfg, is_owner):
        self.db, self.bot, self.chat, self.cfg, self._is_owner = db, bot, chat, cfg, is_owner

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/orgs", self.mine), Route("/api/orgs", self.create, methods=["POST"]),
            Route("/api/orgs/join", self.join, methods=["POST"]),
            Route("/api/orgs/requests/{oid:int}", self.answer_request, methods=["POST"]),
            Route("/api/orgs/{id:int}", self.info), Route("/api/orgs/{id:int}", self.update, methods=["PUT"]),
            Route("/api/orgs/{id:int}", self.delete, methods=["DELETE"]),
            Route("/api/orgs/{id:int}/logo", self.logo), Route("/api/orgs/{id:int}/logo", self.set_logo, methods=["POST"]),
            Route("/api/orgs/{id:int}/members", self.add_member, methods=["POST"]),
            Route("/api/orgs/{id:int}/members/{tg:int}", self.set_member, methods=["PUT"]),
            Route("/api/orgs/{id:int}/members/{tg:int}", self.remove_member, methods=["DELETE"]),
            Route("/api/orgs/{id:int}/invite", self.invite, methods=["POST"]),
            Route("/api/orgs/{id:int}/invites/{code}", self.revoke, methods=["DELETE"]),
            Route("/api/orgs/{id:int}/chats", self.new_chat, methods=["POST"]),
            Route("/api/orgs/{id:int}/events", self.events), Route("/api/orgs/{id:int}/events", self.add_event, methods=["POST"]),
            Route("/api/orgs/{id:int}/events/{eid}", self.put_event, methods=["PUT"]),
            Route("/api/orgs/{id:int}/events/{eid}", self.del_event, methods=["DELETE"]),
            Route("/api/orgs/{id:int}/time", self.time_sheet),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    # --- who may do what ---------------------------------------------------------------------
    def _org(self, oid: int) -> dict | None:
        rows = self._q("SELECT id, owner, name, about, color, logo_v, comp, created_at FROM orgs WHERE id=?", (oid,))
        return dict(rows[0]) if rows else None

    def _role(self, oid: int, uid: int) -> str | None:
        rows = self._q("SELECT role FROM org_members WHERE org=? AND tg_id=?", (oid, uid))
        return rows[0][0] if rows else None

    def live(self, org: dict) -> bool:
        """A company works while its owner keeps the subscription (or it was given for free)."""
        return bool(org["comp"]) or self.db.entitled(org["owner"], "business")

    def module(self, org: dict, mod: str) -> bool:
        return bool(org["comp"]) or self.db.entitled(org["owner"], mod)

    def _get(self, request: Request, admin: bool = False):
        oid, uid = request.path_params["id"], self._uid(request)
        org, role = self._org(oid), self._role(oid, uid)
        if not org or not role or (admin and role not in ("owner", "admin")):
            return None, None
        return org, role

    async def _tell(self, tg: int, key: str, **kw) -> None:
        user = self.db.get_user(tg)
        if user and self.bot.enabled:
            lang = i18n.user_lang(user)
            await self.bot.notify_user(tg, i18n.t(key, lang, **{k: esc(str(v)) for k, v in kw.items()}), title=str(kw.get("org", ""))[:60],
                                       url="/#/a/business", reply_markup=self.bot.open_button(lang))

    # --- my companies ------------------------------------------------------------------------
    async def mine(self, request: Request) -> Response:
        uid = self._uid(request)
        rows = self._q("SELECT o.id, o.name, o.color, o.logo_v, o.owner, o.comp, m.role, m.title FROM org_members m JOIN orgs o ON o.id=m.org "
                       "WHERE m.tg_id=? ORDER BY o.name", (uid,))
        out = []
        for r in rows:
            org = dict(r)
            out.append({"id": org["id"], "name": org["name"], "color": org["color"], "logo_v": org["logo_v"], "role": org["role"], "title": org["title"],
                        "live": self.live(org), "modules": {"time": self.module(org, "biz_time")}})
        owns = self._q("SELECT 1 FROM orgs WHERE owner=? LIMIT 1", (uid,))
        may = request.state.owner or self.db.entitled(uid, "business")
        requests = [{"org": r["org"], "name": r["name"], "role": r["role"], "by": self.chat._name(r["by"])}
                    for r in self._q("SELECT q.org, q.role, q.by, o.name FROM org_requests q JOIN orgs o ON o.id=q.org WHERE q.tg_id=?", (uid,))]
        return JSONResponse({"orgs": out, "requests": requests, "can_create": bool(may and not owns), "subscribed": bool(may)})

    async def answer_request(self, request: Request) -> Response:
        """Join a company you were invited to — or say no."""
        oid, uid = request.path_params["oid"], self._uid(request)
        rows = self._q("SELECT role FROM org_requests WHERE org=? AND tg_id=?", (oid, uid))
        org = self._org(oid)
        if not rows or not org:
            return Response(status_code=404)
        self._q("DELETE FROM org_requests WHERE org=? AND tg_id=?", (oid, uid))
        if (await request.json()).get("accept") and self.live(org):
            self._attach(oid, uid, rows[0][0])
            await self._tell(org["owner"], "bot.org_joined", org=org["name"], name=self.chat._name(uid))
            return JSONResponse({"ok": True, "id": oid})
        return JSONResponse({"ok": True})

    async def create(self, request: Request) -> Response:
        uid = self._uid(request)
        if not (request.state.owner or self.db.entitled(uid, "business")):
            return JSONResponse({"error": "need_subscription"}, status_code=402)
        if self._q("SELECT 1 FROM orgs WHERE owner=? LIMIT 1", (uid,)):
            return JSONResponse({"error": "has_company"}, status_code=409)
        b = await request.json()
        name = str(b.get("name") or "").strip()[:60]
        if not name:
            return Response(status_code=400)
        now = int(time.time())
        with self.db._lock:
            cur = self.db._conn.execute("INSERT INTO orgs(owner, name, about, color, created_at, comp) VALUES (?,?,?,?,?,?)",
                                        (uid, name, str(b.get("about") or "")[:500], "#2f6fed", now, int(bool(request.state.owner))))
            oid = cur.lastrowid
        self._q("INSERT INTO org_members(org, tg_id, role, joined_at) VALUES (?,?, 'owner', ?)", (oid, uid, now))
        self._chat(oid, i18n.t("org.general_chat", i18n.user_lang(request.state.user)), uid)
        return JSONResponse({"id": oid})

    def _chat(self, oid: int, name: str, by: int) -> str:
        """A company chat: every member is in it, now and later."""
        cid = secrets.token_urlsafe(8)
        self._q("INSERT INTO chats(id, name, owner, created_at, kind, org) VALUES (?,?,?,?, 'group', ?)", (cid, name[:60], by, int(time.time()), oid))
        for (tg,) in self._q("SELECT tg_id FROM org_members WHERE org=?", (oid,)):
            self._q("INSERT OR IGNORE INTO chat_members(chat, tg_id, role) VALUES (?,?,?)", (cid, tg, "owner" if tg == by else "member"))
        return cid

    async def info(self, request: Request) -> Response:
        org, role = self._get(request)
        if not org:
            return Response(status_code=404)
        oid, uid = org["id"], self._uid(request)
        members = [{"tg_id": r["tg_id"], "role": r["role"], "title": r["title"], "name": self.chat._name(r["tg_id"]),
                    "yanos_id": (self.db.get_user(r["tg_id"]) or {}).get("yanos_id"), "pres": self.chat.presence(r["tg_id"])}
                   for r in self._q("SELECT * FROM org_members WHERE org=? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, joined_at", (oid,))]
        chats = [{"id": r[0], "name": r[1]} for r in self._q("SELECT id, name FROM chats WHERE org=? AND kind='group' ORDER BY created_at", (oid,))]
        invites = [{"code": r["code"], "role": r["role"], "expires": r["expires"], "uses": r["uses"]}
                   for r in self._q("SELECT * FROM org_invites WHERE org=? AND expires>?", (oid, int(time.time())))] if role in ("owner", "admin") else []
        return JSONResponse({"id": oid, "name": org["name"], "about": org["about"], "color": org["color"], "logo_v": org["logo_v"], "role": role, "me": uid,
                             "live": self.live(org), "modules": {"time": self.module(org, "biz_time")}, "members": members, "chats": chats, "invites": invites,
                             "owner_name": self.chat._name(org["owner"])})

    async def update(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        if not org:
            return Response(status_code=404)
        b = await request.json()
        if b.get("name"):
            self._q("UPDATE orgs SET name=? WHERE id=?", (str(b["name"]).strip()[:60], org["id"]))
        if "about" in b:
            self._q("UPDATE orgs SET about=? WHERE id=?", (str(b["about"] or "")[:500], org["id"]))
        if COLOR_RE.match(str(b.get("color") or "")):
            self._q("UPDATE orgs SET color=? WHERE id=?", (b["color"], org["id"]))
        return await self.info(request)

    async def delete(self, request: Request) -> Response:
        org, role = self._get(request)
        if not org or role != "owner":
            return Response(status_code=404)
        oid = org["id"]
        members = [r[0] for r in self._q("SELECT tg_id FROM org_members WHERE org=?", (oid,))]
        for tg in members:
            self._detach_job(oid, tg)
        for (cid,) in self._q("SELECT id FROM chats WHERE org=?", (oid,)):
            for t in ("chat_messages", "chat_members", "chat_reactions"):
                self._q(f"DELETE FROM {t} WHERE chat=?", (cid,))
        self._q("DELETE FROM chats WHERE org=?", (oid,))
        self._q("DELETE FROM docs WHERE app='org' AND owner=?", (-oid,))
        for t in ("org_members", "org_invites"):
            self._q(f"DELETE FROM {t} WHERE org=?", (oid,))
        self._q("DELETE FROM orgs WHERE id=?", (oid,))
        return JSONResponse({"ok": True})

    async def logo(self, request: Request) -> Response:
        org, _ = self._get(request)
        rows = self._q("SELECT logo FROM orgs WHERE id=?", (org["id"],)) if org else []
        if not rows or not rows[0][0]:
            return Response(status_code=404)
        data = bytes(rows[0][0])
        return Response(data, media_type="image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg",
                        headers={"cache-control": "private, max-age=86400", "x-content-type-options": "nosniff"})

    async def set_logo(self, request: Request) -> Response:
        org, _ = self._get(request, admin=True)
        if not org:
            return Response(status_code=404)
        body = await request.body()
        if not body or len(body) > LOGO_LIMIT or not (body[:3] == b"\xff\xd8\xff" or body[:8] == b"\x89PNG\r\n\x1a\n" or body[8:12] == b"WEBP"):
            return JSONResponse({"error": "bad_logo"}, status_code=400)
        self._q("UPDATE orgs SET logo=?, logo_v=logo_v+1 WHERE id=?", (body, org["id"]))
        return JSONResponse({"ok": True})

    # --- people --------------------------------------------------------------------------------
    def _attach(self, oid: int, tg: int, role: str = "member") -> None:
        """Join a company: into its chats, and (with time tracking) a company job in the person's Work."""
        self._q("INSERT OR IGNORE INTO org_members(org, tg_id, role, joined_at) VALUES (?,?,?,?)", (oid, tg, role, int(time.time())))
        for (cid,) in self._q("SELECT id FROM chats WHERE org=? AND kind='group'", (oid,)):
            self._q("INSERT OR IGNORE INTO chat_members(chat, tg_id, role) VALUES (?,?, 'member')", (cid, tg))
        org = self._org(oid)
        if org and self.module(org, "biz_time") and not self.db.doc("work", tg, "jobs", f"org-{oid}"):
            self.db.put_doc("work", tg, "jobs", f"org-{oid}", json.dumps({"name": org["name"], "org": oid, "pay": "hour", "rate": 0, "currency": "PLN",
                                                                          "color": org["color"] or "#2f6fed", "active": True, "finance": False, "payday": 0,
                                                                          "since": dt.date.today().isoformat()}, ensure_ascii=False))

    def _detach_job(self, oid: int, tg: int) -> None:
        """Removed from a company: the Work job stays as the person's own record, no longer linked to the company."""
        row = self.db.doc("work", tg, "jobs", f"org-{oid}")
        if row:
            data = json.loads(row["data"])
            data.update({"org": None, "active": False, "until": dt.date.today().isoformat()})
            self.db.put_doc("work", tg, "jobs", f"org-{oid}", json.dumps(data, ensure_ascii=False))

    def _detach(self, oid: int, tg: int) -> None:
        self._q("DELETE FROM org_members WHERE org=? AND tg_id=?", (oid, tg))
        for (cid,) in self._q("SELECT c.id FROM chats c JOIN chat_members m ON m.chat=c.id WHERE c.org=? AND m.tg_id=?", (oid, tg)):
            self._q("DELETE FROM chat_members WHERE chat=? AND tg_id=?", (cid, tg))
            if self._q("SELECT kind FROM chats WHERE id=?", (cid,))[0][0] == "dm":        # a company DM ends with the job
                for t in ("chat_messages", "chat_members", "chat_reactions"):
                    self._q(f"DELETE FROM {t} WHERE chat=?", (cid,))
                self._q("DELETE FROM chats WHERE id=?", (cid,))
        self._detach_job(oid, tg)

    async def add_member(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        if not org or not self.live(org):
            return Response(status_code=404 if not org else 402)
        b = await request.json()
        if not self.chat.lookup_ok(self._uid(request)):
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        target = self.db.find_by_yanos_id(str(b.get("yanos_id") or ""))
        if not target:
            return JSONResponse({"error": "not_found"}, status_code=404)
        if self._q("SELECT COUNT(*) FROM org_members WHERE org=?", (org["id"],))[0][0] >= MAX_MEMBERS:
            return JSONResponse({"error": "too_many"}, status_code=400)
        new_role = b.get("role") if b.get("role") in ("admin", "member") and role == "owner" else "member"
        if not self._role(org["id"], target["tg_id"]):                 # an invitation they accept or decline
            self._q("INSERT OR REPLACE INTO org_requests(org, tg_id, role, by, ts) VALUES (?,?,?,?,?)",
                    (org["id"], target["tg_id"], new_role, self._uid(request), int(time.time())))
            await self._tell(target["tg_id"], "bot.org_invited", org=org["name"], name=self.chat._name(self._uid(request)))
            if getattr(self, "notify", None):
                self.notify(target["tg_id"], "org_invite", {"name": self.chat._name(self._uid(request)), "org": org["name"]}, "/#/a/business")
        return JSONResponse({"ok": True, "invited": True, "name": self.chat._name(target["tg_id"])})

    async def set_member(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        tg = request.path_params["tg"]
        target = self._role(org["id"], tg) if org else None
        if not org or not target or target == "owner":
            return Response(status_code=404)
        b = await request.json()
        if "title" in b:
            self._q("UPDATE org_members SET title=? WHERE org=? AND tg_id=?", (str(b["title"] or "")[:60], org["id"], tg))
        if b.get("role") in ("admin", "member") and role == "owner":
            self._q("UPDATE org_members SET role=? WHERE org=? AND tg_id=?", (b["role"], org["id"], tg))
        return JSONResponse({"ok": True})

    async def remove_member(self, request: Request) -> Response:
        """An admin removes someone, or a member leaves. The owner can not leave (delete the company instead)."""
        oid, uid, tg = request.path_params["id"], self._uid(request), request.path_params["tg"]
        org, me, target = self._org(oid), self._role(oid, uid), self._role(oid, tg)
        if not org or not me or not target or target == "owner":
            return Response(status_code=404)
        if tg != uid and (me not in ("owner", "admin") or (target == "admin" and me != "owner")):
            return Response(status_code=403)
        self._detach(oid, tg)
        if tg != uid:                                  # someone was put out: the links they might have stop working
            self._q("DELETE FROM org_invites WHERE org=?", (oid,))
            await self._tell(tg, "bot.org_removed", org=org["name"])
        return JSONResponse({"ok": True})

    async def invite(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        if not org or not self.live(org):
            return Response(status_code=404)
        code = secrets.token_urlsafe(9)
        r = (await request.json()).get("role")
        self._q("INSERT INTO org_invites(code, org, created_by, role, expires) VALUES (?,?,?,?,?)",
                (code, org["id"], self._uid(request), r if r == "admin" and role == "owner" else "member", int(time.time()) + 7 * 86400))
        return JSONResponse({"code": code})

    async def revoke(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        if not org:
            return Response(status_code=404)
        self._q("DELETE FROM org_invites WHERE org=? AND code=?", (org["id"], request.path_params["code"]))
        return JSONResponse({"ok": True})

    async def join(self, request: Request) -> Response:
        uid = self._uid(request)
        code = str((await request.json()).get("code") or "")
        rows = self._q("SELECT * FROM org_invites WHERE code=? AND expires>? AND uses<?", (code, int(time.time()), MAX_INVITE_USES))
        if not rows:
            return JSONResponse({"error": "bad_code"}, status_code=404)
        inv = dict(rows[0])
        org = self._org(inv["org"])
        if not org or not self.live(org):
            return JSONResponse({"error": "bad_code"}, status_code=404)
        if not self._role(org["id"], uid):
            self._attach(org["id"], uid, inv["role"])
            self._q("UPDATE org_invites SET uses=uses+1 WHERE code=?", (code,))
            await self._tell(org["owner"], "bot.org_joined", org=org["name"], name=self.chat._name(uid))
        return JSONResponse({"id": org["id"], "name": org["name"]})

    async def new_chat(self, request: Request) -> Response:
        org, role = self._get(request, admin=True)
        if not org or not self.live(org):
            return Response(status_code=404)
        name = str((await request.json()).get("name") or "").strip()
        if not name:
            return Response(status_code=400)
        return JSONResponse({"id": self._chat(org["id"], name, self._uid(request))})

    # --- the company calendar -------------------------------------------------------------------
    async def events(self, request: Request) -> Response:
        org, role = self._get(request)
        if not org:
            return Response(status_code=404)
        out = []
        for r in self.db.docs("org", -org["id"], "events"):
            d = json.loads(r["data"])
            out.append({"id": r["id"], **d, "author_name": self.chat._name(d.get("author", 0)), "can_edit": role in ("owner", "admin") or d.get("author") == self._uid(request)})
        return JSONResponse({"events": out})

    def _event(self, b: dict) -> dict:
        ev = {k: str(b.get(k) or "")[:2000 if k == "notes" else 200] for k in EVENT_FIELDS}
        if not COLOR_RE.match(ev["color"]):
            ev["color"] = ""                            # shown in every member's page style: only #rrggbb
        try:
            dt.date.fromisoformat(ev["date"])
        except ValueError:
            raise ValueError("date") from None
        return ev

    async def add_event(self, request: Request) -> Response:
        org, role = self._get(request)
        if not org or not self.live(org):
            return Response(status_code=404)
        try:
            ev = self._event(await request.json())
        except ValueError:
            return Response(status_code=400)
        if not ev["title"]:
            return Response(status_code=400)
        eid = secrets.token_urlsafe(9)
        self.db.put_doc("org", -org["id"], "events", eid, json.dumps({**ev, "author": self._uid(request)}, ensure_ascii=False))
        return JSONResponse({"id": eid})

    async def put_event(self, request: Request) -> Response:
        org, role = self._get(request)
        row = self.db.doc("org", -org["id"], "events", request.path_params["eid"]) if org else None
        if not row:
            return Response(status_code=404)
        old = json.loads(row["data"])
        if role not in ("owner", "admin") and old.get("author") != self._uid(request):
            return Response(status_code=403)
        try:
            ev = self._event(await request.json())
        except ValueError:
            return Response(status_code=400)
        self.db.put_doc("org", -org["id"], "events", request.path_params["eid"], json.dumps({**ev, "author": old.get("author")}, ensure_ascii=False))
        return JSONResponse({"ok": True})

    async def del_event(self, request: Request) -> Response:
        org, role = self._get(request)
        row = self.db.doc("org", -org["id"], "events", request.path_params["eid"]) if org else None
        if not row:
            return Response(status_code=404)
        if role not in ("owner", "admin") and json.loads(row["data"]).get("author") != self._uid(request):
            return Response(status_code=403)
        self.db.delete_doc("org", -org["id"], "events", request.path_params["eid"])
        return JSONResponse({"ok": True})

    # --- time tracking (module biz_time) ----------------------------------------------------------
    @staticmethod
    def _hours(s: dict) -> float:
        def m(t):
            h, _, mi = str(t or "0:0").partition(":")
            return int(h) * 60 + int(mi[:2]) if h.isdigit() and mi[:2].isdigit() else None
        try:
            a, b = m(s.get("end")), m(s.get("start"))
            if a is None or b is None:
                return 0.0
            d = a - b
            d += 1440 if d <= 0 else 0
            return max(0.0, min(24.0, (d - int(float(s.get("break") or 0))) / 60))
        except (TypeError, ValueError):
            return 0.0

    async def time_sheet(self, request: Request) -> Response:
        """Hours of every member in a month from their company job in Work (written shifts + the weekly schedule)."""
        org, role = self._get(request, admin=True)
        if not org or not self.module(org, "biz_time"):
            return Response(status_code=404)
        month = str(request.query_params.get("month") or dt.date.today().isoformat()[:7])[:7]
        try:
            first = dt.date.fromisoformat(month + "-01")
        except ValueError:
            return Response(status_code=400)
        nxt = (first.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
        days = [first + dt.timedelta(days=i) for i in range((nxt - first).days)]
        today = dt.date.today()
        out = []
        for (tg, title) in self._q("SELECT tg_id, title FROM org_members WHERE org=?", (org["id"],)):
            job_row = self.db.doc("work", tg, "jobs", f"org-{org['id']}")
            job = json.loads(job_row["data"]) if job_row else {}
            shifts = [json.loads(r["data"]) for r in self.db.docs("work", tg, "shifts")]
            shifts = [s for s in shifts if s.get("job") == f"org-{org['id']}" and str(s.get("date", "")).startswith(month)]
            sched = job.get("schedule") or {}
            rows, hours, sick, vac = [], 0.0, 0, 0
            for d in days:
                iso = d.isoformat()
                real = [s for s in shifts if s.get("date") == iso]
                if not real and sched.get("days") and d.isoweekday() in sched["days"] and iso >= str(sched.get("from") or "") and d <= today:
                    real = [{"date": iso, "start": sched.get("start"), "end": sched.get("end"), "break": sched.get("break", 0), "kind": "work", "planned": True}]
                for s in real:
                    kind = s.get("kind") or "work"
                    h = self._hours(s) if kind == "work" else 0.0
                    hours += h
                    sick += kind == "sick"
                    vac += kind == "vacation"
                    rows.append({"date": iso, "kind": kind, "start": s.get("start", ""), "end": s.get("end", ""), "hours": round(h, 2), "planned": bool(s.get("planned"))})
            out.append({"tg_id": tg, "name": self.chat._name(tg), "title": title, "hours": round(hours, 2), "sick": sick, "vacation": vac,
                        "days": len({r["date"] for r in rows if r["kind"] == "work"}), "shifts": rows})
        return JSONResponse({"month": month, "people": sorted(out, key=lambda p: p["name"].lower())})
