"""The bell: notices that stay until they are seen (a new YanOS version for everyone; invitations and requests for
one person), plus live counters of unread chats and new mail. Texts are written by the app from the kind and its
data, in the reader's language.
"""
from __future__ import annotations

import json
import time

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from . import i18n

KEEP_DAYS = 60
KINDS = ("update", "chat_invite", "cal_invite", "album_invite", "org_invite", "realms_turn", "dev_submit", "dev_review")


class Notices:
    def __init__(self, db, can_use):
        self.db, self.can_use = db, can_use

    def routes(self, guard) -> list[Route]:
        r = [Route("/api/notices", self.mine), Route("/api/notices/read", self.read, methods=["POST"])]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    def add(self, tg: int, kind: str, data: dict | None = None, url: str = "") -> None:
        """tg = 0: for everyone (a release)."""
        if kind not in KINDS:
            return
        self._q("INSERT INTO notices(tg_id, kind, data, url, ts) VALUES (?,?,?,?,?)",
                (tg, kind, json.dumps(data or {}, ensure_ascii=False)[:2000], url[:200], int(time.time())))
        self._q("DELETE FROM notices WHERE ts < ?", (int(time.time()) - KEEP_DAYS * 86400,))

    def release(self, label: str) -> None:
        """Called on start: a new release becomes one notice for everybody (once per release)."""
        if not label or self.db.kv_get("notice_release") == label:
            return
        self.db.kv_set("notice_release", label)
        self.add(0, "update", {"v": label}, "")

    def counters(self, request: Request, uid: int) -> dict:
        chat = mail = 0
        if self.can_use(request, "chat"):
            chat = self._q("SELECT COALESCE(SUM((SELECT COUNT(*) FROM chat_messages x WHERE x.chat=m.chat AND x.id>m.last_read AND x.tg_id!=?)), 0) "
                           "FROM chat_members m WHERE m.tg_id=? AND COALESCE(m.muted, 0)=0", (uid, uid))[0][0]
        if self.can_use(request, "mail"):
            # only boxes with notifications on; what was there when "mark all as read" was pressed does not count
            mail = sum(a.get("unread", 0) for a in self.db.mail_accounts(uid) if a.get("notify", True))
            seen = int(self.db.kv_get(f"mailseen:{uid}") or 0)
            if mail < seen:
                self.db.kv_set(f"mailseen:{uid}", str(mail))
                seen = mail
            mail -= seen
        return {"chat": int(chat or 0), "mail": int(mail or 0)}

    async def mine(self, request: Request) -> JSONResponse:
        uid = request.state.user["tg_id"]
        since = max(int(request.state.user.get("created_at") or 0) - 86400, int(time.time()) - KEEP_DAYS * 86400)
        rows = self._q("SELECT n.id, n.tg_id, n.kind, n.data, n.url, n.ts, r.notice_id AS seen FROM notices n "
                       "LEFT JOIN notice_reads r ON r.notice_id=n.id AND r.tg_id=? WHERE n.tg_id IN (0, ?) AND n.ts>=? ORDER BY n.ts DESC LIMIT 40",
                       (uid, uid, since))
        lang = i18n.user_lang(request.state.user)
        items = [{"id": r["id"], "kind": r["kind"], "data": json.loads(r["data"] or "{}"), "url": r["url"], "ts": r["ts"], "read": bool(r["seen"])} for r in rows]
        for i in items:   # the ready sentence in the reader's language, for clients without the web strings (Android)
            i["text"] = _text(i["kind"], i["data"], lang)
        return JSONResponse({"items": items, "unread": sum(1 for i in items if not i["read"]), **self.counters(request, uid)})

    async def read(self, request: Request) -> JSONResponse:
        uid, b = request.state.user["tg_id"], await request.json()
        if b.get("all"):
            ids = [r[0] for r in self._q("SELECT id FROM notices WHERE tg_id IN (0, ?)", (uid,))]
            # chats: everything read; mail: today's count becomes the baseline
            self._q("UPDATE chat_members SET last_read=COALESCE((SELECT MAX(id) FROM chat_messages x WHERE x.chat=chat_members.chat), last_read) WHERE tg_id=?", (uid,))
            mail = sum(a.get("unread", 0) for a in self.db.mail_accounts(uid) if a.get("notify", True))
            self.db.kv_set(f"mailseen:{uid}", str(mail))
        else:
            ids = [int(x) for x in (b.get("ids") or [])[:100] if str(x).isdigit()]
        for i in ids:
            self._q("INSERT OR IGNORE INTO notice_reads(tg_id, notice_id) VALUES (?,?)", (uid, i))
        return JSONResponse({"ok": True})


class _Blank(dict):
    def __missing__(self, key):
        return ""


def _text(kind: str, data: dict, lang: str) -> str:
    key = f"bell.k_{kind}"
    tpl = i18n.t(key, lang)
    if tpl == key:
        return kind
    try:
        return tpl.format_map(_Blank({k: str(v) for k, v in (data or {}).items()}))
    except (ValueError, IndexError):
        return tpl
