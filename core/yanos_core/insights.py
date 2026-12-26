"""Time in apps (each person sees their own; the owner sees everyone's in the admin) and ideas / bug reports.

The launcher counts the seconds an app is open and visible and sends them about once a minute (POST /api/usage).
Rows are per day, person and app (seconds, opens) — no content, no clicks, nothing about what was done in the app.
"""
from __future__ import annotations

import datetime as dt
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .apps import catalogue
from .fmt import esc

KINDS = ("idea", "bug", "complaint", "other", "crash")   # crash: sent by the Android client after it fell


def today() -> str:
    return dt.date.today().isoformat()


class Insights:
    def __init__(self, db, bot, registry, can_use):
        self.db, self.bot, self.registry, self.can_use = db, bot, registry, can_use
        self._fb_hits: dict[int, list[float]] = {}

    def routes(self, guard) -> list[Route]:
        r = [Route("/api/usage", self.record, methods=["POST"]), Route("/api/usage/me", self.mine),
             Route("/api/feedback", self.feedback, methods=["POST"])]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    async def record(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        if request.state.user.get("_audit_by"):
            return JSONResponse({"ok": True})          # the owner looking around in support mode is not counted
        try:
            b = await request.json()
            app, secs, opened = str(b.get("app", "")), int(b.get("seconds") or 0), bool(b.get("open"))
        except (ValueError, TypeError, AttributeError):
            return Response(status_code=400)
        if not 0 <= secs <= 3600 or app not in {a.id for a in catalogue(self.registry)} or not self.can_use(request, app):
            return Response(status_code=400)
        self.db._q("INSERT INTO app_time VALUES (?,?,?,?,?) ON CONFLICT(day, tg_id, app) DO UPDATE SET seconds=seconds+excluded.seconds, opens=opens+excluded.opens",
                   (today(), uid, app, secs, int(opened)))
        return JSONResponse({"ok": True})

    async def mine(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        days = max(1, min(int(request.query_params.get("days") or 7), 90))
        since = (dt.date.today() - dt.timedelta(days=days - 1)).isoformat()
        rows = self.db._q("SELECT day, app, seconds, opens FROM app_time WHERE tg_id=? AND day>=? ORDER BY day", (uid, since))
        return JSONResponse({"days": days, "rows": [dict(r) for r in rows]})

    async def feedback(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        try:
            b = await request.json()
        except ValueError:
            return Response(status_code=400)
        text, kind = str(b.get("text", "")).strip()[:4000], b.get("kind") if b.get("kind") in KINDS else "other"
        if not text:
            return Response(status_code=400)
        now = time.time()
        hits = [t for t in self._fb_hits.get(uid, []) if now - t < 3600]
        if len(hits) >= 10:
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        self._fb_hits[uid] = hits + [now]
        app = str(b.get("app", ""))[:40]
        with self.db._lock:
            cur = self.db._conn.execute("INSERT INTO feedback(tg_id, kind, text, app, status, created_at) VALUES (?,?,?,?, 'new', ?)",
                                        (uid, kind, text, app, int(now)))
            fid = cur.lastrowid
        if self.bot.enabled:
            u = request.state.user
            label = {"idea": "💡 Идея", "bug": "🐞 Ошибка", "complaint": "⚠️ Жалоба", "other": "✉️ Сообщение", "crash": "💥 Сбой клиента"}[kind]
            msg = await self.bot.send_get(self.bot.cfg.owner_id, f"{label} · <b>{esc(u.get('nickname') or u.get('first_name') or '')}</b>"
                                          f"{' · ' + esc(app) if app else ''}\n\n{esc(text)}\n\n<i>Ответьте на это сообщение (Reply) — ответ уйдёт автору. "
                                          f"Все обращения — в админке.</i>")
            if msg:
                self.db.kv_set(f"support_msg:{msg}", str(uid))     # the owner's Reply goes back to the author (bot.owner_reply)
        self.db.audit(uid, "feedback", kind, text[:100])
        return JSONResponse({"ok": True, "id": fid})


# ---- admin side ---------------------------------------------------------------------------------
def analytics(db, registry, days: int, lang: str) -> dict:
    """Per app: people, opens, time; per person (inside each app): time; and people active per day."""
    since = (dt.date.today() - dt.timedelta(days=days - 1)).isoformat()
    rows = [dict(r) for r in db._q("SELECT day, tg_id, app, seconds, opens FROM app_time WHERE day>=?", (since,))]
    names = {}

    def name(uid):
        if uid not in names:
            u = db.get_user(uid) or {}
            names[uid] = u.get("nickname") or u.get("first_name") or str(uid)
        return names[uid]
    apps: dict[str, dict] = {}
    for r in rows:
        a = apps.setdefault(r["app"], {"app": r["app"], "seconds": 0, "opens": 0, "people": {}})
        a["seconds"] += r["seconds"]
        a["opens"] += r["opens"]
        a["people"][r["tg_id"]] = a["people"].get(r["tg_id"], 0) + r["seconds"]
    out = []
    for a in apps.values():
        out.append({"app": a["app"], "seconds": a["seconds"], "opens": a["opens"], "users": len(a["people"]),
                    "top": [{"tg_id": u, "name": name(u), "seconds": s} for u, s in sorted(a["people"].items(), key=lambda x: -x[1])[:10]]})
    daily: dict[str, set] = {}
    for r in rows:
        daily.setdefault(r["day"], set()).add(r["tg_id"])
    series = [{"day": (dt.date.today() - dt.timedelta(days=i)).isoformat()} for i in range(days - 1, -1, -1)]
    for s in series:
        s["users"] = len(daily.get(s["day"], ()))
    return {"days": days, "apps": sorted(out, key=lambda x: -x["seconds"]), "daily": series,
            "people": len({r["tg_id"] for r in rows}), "seconds": sum(r["seconds"] for r in rows)}
