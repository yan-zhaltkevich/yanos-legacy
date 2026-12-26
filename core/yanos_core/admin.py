"""Admin API (owner only) + the admin single-page app."""
from __future__ import annotations

import json
import re
import secrets
import time
from pathlib import Path

import httpx
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse, Response
from starlette.routing import Route

from .apps import DEFAULT_BADGES, catalogue, title_for
from .fmt import esc
from .files import file_row_from_message
from .sites import safe_url
from .auth import Auth, origin_ok
from .bot import Bot
from .config import Config
from .db import DB
from .metrics import Metrics
from .projects import Ctl, Registry, read_releases
from .security import USER_HEADER, project_key
from .security import hash_token, new_token
from . import crypto, i18n

WEB = Path(__file__).parent / "web"
# AWS Fargate (Linux/ARM, us-east-1) list prices; editable in the admin. "task" = an always-on 0.25 vCPU / 0.5 GB task.
DEFAULT_RATES = {"vcpu_hour": 0.03238, "gb_hour": 0.00356, "task_vcpu": 0.25, "task_gb": 0.5}


class Admin:
    def __init__(self, cfg: Config, db: DB, auth: Auth, registry: Registry, metrics: Metrics, ctl: Ctl, bot: Bot):
        self.cfg, self.db, self.auth, self.registry, self.metrics, self.ctl, self.bot = cfg, db, auth, registry, metrics, ctl, bot
        self.devs = None                 # developer accounts and app review (devs.py), set by YanOS
        self.forms = None                # questionnaires (forms.py), set by YanOS

    def routes(self) -> list[Route]:
        r = [
            Route("/api/me", self.me),
            Route("/api/overview", self.overview),
            Route("/api/history", self.history),
            Route("/api/projects/{name}", self.project),
            Route("/api/projects/{name}/logs", self.project_logs),
            Route("/api/projects/{name}/key", self.project_key),
            Route("/api/projects/{name}/developers", self.project_developer, methods=["POST"]),
            Route("/api/projects/{name}/{action:str}", self.project_action, methods=["POST"]),
            Route("/api/core/logs", self.core_logs),
            Route("/api/users", self.users),
            Route("/api/users/{tg_id:int}/transfer", self.user_transfer, methods=["POST"]),
            Route("/api/users/{tg_id:int}/ban", self.user_ban, methods=["POST"]),
            Route("/api/users/{tg_id:int}/support", self.user_support, methods=["POST"]),
            Route("/api/users/{tg_id:int}/grant", self.user_grant, methods=["POST"]),
            Route("/api/users/{tg_id:int}/apps", self.user_apps),
            Route("/api/users/{tg_id:int}/apps", self.set_user_apps, methods=["POST"]),
            Route("/api/users/{tg_id:int}/owned", self.user_owned),
            Route("/api/users/{tg_id:int}/{decision:str}", self.user_decision, methods=["POST"]),
            Route("/api/audit", self.audit),
            Route("/api/releases", self.releases),
            Route("/api/android-releases", self.android_releases),
            Route("/api/release-token/{app}", self.release_token, methods=["POST"]),
            Route("/api/releases/{action:str}", self.release_action, methods=["POST"]),
            Route("/api/groups", self.groups), Route("/api/groups", self.group_create, methods=["POST"]),
            Route("/api/groups/{gid:int}", self.group_update, methods=["PUT"]),
            Route("/api/groups/{gid:int}", self.group_delete, methods=["DELETE"]),
            Route("/api/groups/{gid:int}/members", self.group_member, methods=["POST"]),
            Route("/api/access", self.access), Route("/api/access/{app}", self.access_set, methods=["PUT"]),
            Route("/api/invites", self.invites), Route("/api/invites", self.invite_create, methods=["POST"]),
            Route("/api/invites/{code}", self.invite_delete, methods=["DELETE"]),
            Route("/api/sites", self.sites), Route("/api/sites/{slug}/{action:str}", self.site_action, methods=["POST"]),
            Route("/api/service/{unit}", self.service), Route("/api/rates", self.set_rates, methods=["PUT"]),
            Route("/api/storage/migrate", self.storage_migrate, methods=["POST"]),
            Route("/api/prices", self.prices), Route("/api/prices/{app}", self.set_price, methods=["PUT"]),
            Route("/api/store-meta/{app}", self.set_store_meta, methods=["PUT"]),
            Route("/api/analytics", self.analytics), Route("/api/feedback", self.feedback_list),
            Route("/api/feedback/{id:int}", self.feedback_update, methods=["POST"]),
            Route("/api/default-apps", self.default_apps), Route("/api/default-apps", self.set_default_apps, methods=["PUT"]),
            Route("/api/store-meta/{app}/shot", self.add_shot, methods=["POST"]),
            Route("/api/store-shot/{id}", self.store_shot),
            Route("/api/custom-apps", self.add_custom_app, methods=["POST"]),
            Route("/api/static-apps", self.upload_static_app, methods=["POST"]),
            Route("/api/static-apps/{id}/rollback", self.rollback_static_app, methods=["POST"]),
            Route("/api/static-apps/{id}/icon", self.static_app_icon, methods=["POST"]),
            Route("/api/custom-apps/{id}", self.put_custom_app, methods=["PUT"]),
            Route("/api/custom-apps/{id}", self.delete_custom_app, methods=["DELETE"]),
        ]
        if self.devs:                    # before /api/users/{tg_id}/{decision}, which would take ".../developer"
            r = self.devs.admin_routes() + r
        if self.forms:
            r = self.forms.admin_routes() + r
        return [Route(x.path, self._guard(x.endpoint), methods=x.methods) for x in r]

    def _guard(self, handler):
        async def wrapped(request: Request) -> Response:
            user = self.auth.current_user(request)
            if not self.auth.is_owner(user):
                return Response(status_code=404)
            if request.method != "GET" and (request.headers.get("x-yanos") != "1" or not origin_ok(request)):
                return Response(status_code=403)
            request.state.user = user
            return await handler(request)
        return wrapped

    # --- data ----------------------------------------------------------------------
    def _uptime_of(self, st: dict) -> float | None:
        if st.get("active") != "active" or not st.get("since_mono_us") or not self.metrics.system:
            return None
        return max(0.0, self.metrics.system["uptime"] - st["since_mono_us"] / 1e6)

    def _unit_view(self, unit: str) -> dict:
        st = self.metrics.units.get(unit, {})
        return {"active": st.get("active", "unknown"), "sub": st.get("sub", ""), "restarts": st.get("restarts", 0),
                "enabled": st.get("enabled", ""), "result": st.get("result", ""), "cpu": st.get("cpu"),
                "rss": st.get("rss", 0), "uptime": self._uptime_of(st)}

    def _project_view(self, p) -> dict:
        return {"name": p.name, "title": p.title, "type": p.type, "icon": p.icon, "description": p.description,
                "subdomain": p.subdomain, "url": self.registry.url(p), "port": p.port, "mini_app": p.mini_app,
                "mini_app_url": f"https://t.me/{self.cfg.bot_username}/{p.mini_app}" if p.mini_app and self.cfg.bot_username else None,
                "idle_sleep": p.idle_sleep, "has_process": p.has_process,
                "developers": self.devs.project_devs(f"p.{p.name}") if self.devs else [],
                "all_developers": [{"tg_id": t, "name": self.devs.name_of(t)} for t in self.devs.developers()] if self.devs else [],
                "status": self._unit_view(p.unit) if p.has_process else None}

    async def me(self, request: Request) -> Response:
        u = request.state.user
        return JSONResponse({"tg_id": u["tg_id"], "name": u["first_name"], "username": u["username"], "role": "owner",
                             "bot": self.cfg.bot_username, "bot_enabled": self.bot.enabled, "lang": i18n.user_lang(u),
                             "storage": bool(self.bot.storage_chat), "prefs": self._ui_prefs(u["tg_id"])})

    def _ui_prefs(self, tg_id: int) -> dict:
        """The owner's launcher appearance (theme, accent), so the admin looks the same."""
        row = self.db.doc("prefs", tg_id, "ui", "ui")
        try:
            data = json.loads(row["data"]) if row else {}
        except ValueError:
            data = {}
        return {"theme": data.get("theme", "auto"), "accent": data.get("accent", "")}

    # --- load journal: totals, "what it would cost in the cloud", hour-of-week heat map ----------
    def _units(self) -> dict[str, str]:
        units = {p.unit: p.title or p.name for p in self.registry.all() if p.has_process}
        units.update({e.unit: e.title for e in self.cfg.externals})
        units.update({"yanos-core.service": "YanOS core", "cloudflared-yanos.service": "Cloudflare tunnel (YanOS)"})
        return units

    def _rates(self) -> dict:
        try:
            r = json.loads(self.db.kv_get("cost_rates") or "{}")
        except ValueError:
            r = {}
        return {**DEFAULT_RATES, **r}

    async def service(self, request: Request) -> Response:
        unit = request.path_params["unit"]
        units = self._units()
        if unit not in units:
            return Response(status_code=404)
        stats = self.db.service_stats(unit, int(time.time()) - 30 * 86400)
        t, r = stats["totals"], self._rates()
        up_h = (t["up"] or 0) / 60
        cost_usage = t["cpu_hours"] * r["vcpu_hour"] + t["gb_hours"] * r["gb_hour"]
        cost_task = up_h * (r["task_vcpu"] * r["vcpu_hour"] + r["task_gb"] * r["gb_hour"])
        days = max(((t["last"] or 0) - (t["first"] or 0)) / 86400, 1 / 24) if t["first"] else 0
        return JSONResponse({"unit": unit, "title": units[unit], "status": self._unit_view(unit), "rates": r,
                             "totals": {**t, "up_hours": round(up_h, 2), "down_hours": round(((t["minutes"] or 0) - (t["up"] or 0)) / 60, 2),
                                        "days": round(days, 2)},
                             "cost": {"usage": round(cost_usage, 4), "task": round(cost_task, 4),
                                      "per_month_usage": round(cost_usage / days * 30, 2) if days else 0,
                                      "per_month_task": round(cost_task / days * 30, 2) if days else 0},
                             "heat": stats["heat"], "day": stats["day"], "health": self.metrics.health.get(unit)})

    async def set_rates(self, request: Request) -> Response:
        b = await request.json()
        r = {k: float(b[k]) for k in DEFAULT_RATES if k in b and isinstance(b[k], (int, float, str)) and str(b[k]).strip()}
        self.db.kv_set("cost_rates", json.dumps({**self._rates(), **r}))
        return JSONResponse({"ok": True})

    # --- accounts: move to a new Telegram account, ban, support mode ------------------------
    async def user_transfer(self, request: Request) -> Response:
        old, new = request.path_params["tg_id"], int((await request.json()).get("to", 0))
        if old == new or not self.db.get_user(old) or not self.db.get_user(new) or self.cfg.owner_id in (old, new):
            return Response(status_code=400)
        moved = self.db.move_secrets(old, new, lambda blob: crypto.encrypt(self.cfg.master_key, new,
                                                                             crypto.decrypt(self.cfg.master_key, old, blob)))
        self.db.transfer_user(old, new)
        self.db.audit(request.state.user["tg_id"], "user_transfer", f"{old}->{new}", f"secrets={moved}")
        await self.bot.approve(request.state.user["tg_id"], new, None)
        return JSONResponse({"ok": True})

    async def user_ban(self, request: Request) -> Response:
        tg_id = request.path_params["tg_id"]
        if tg_id == self.cfg.owner_id or not self.db.get_user(tg_id):
            return Response(status_code=404)
        reason = str((await request.json()).get("reason", "")).strip()
        self.db.set_ban(tg_id, reason)
        self.db.audit(request.state.user["tg_id"], "user_ban", str(tg_id), reason[:100])
        return JSONResponse({"ok": True})

    async def user_support(self, request: Request) -> Response:
        """Read-only support session as this user on the launcher (logged; the terms describe it)."""
        tg_id = request.path_params["tg_id"]
        if tg_id == self.cfg.owner_id or not self.db.get_user(tg_id):
            return Response(status_code=404)
        token = new_token()
        self.db.create_sso(hash_token(token), tg_id, self.cfg.launcher, ttl=60, audit_by=request.state.user["tg_id"])
        return JSONResponse({"url": f"https://{self.cfg.launcher}/_yanos/auth/sso?t={token}"})

    # --- store: prices in Telegram Stars, free gifts, sales --------------------------------
    async def analytics(self, request: Request) -> Response:
        from .insights import analytics
        days = max(1, min(int(request.query_params.get("days") or 30), 365))
        data = analytics(self.db, self.registry, days, i18n.user_lang(request.state.user))
        lang = i18n.user_lang(request.state.user)
        titles = {a.id: title_for(a, lang, a.id) if a.kind in ("link", "static") else a.id[2:] if a.kind == "project" else None for a in catalogue(self.registry)}
        for a in data["apps"]:
            a["title"] = titles.get(a["app"])
        return JSONResponse(data)

    async def feedback_list(self, request: Request) -> Response:
        rows = [dict(r) for r in self.db._q("SELECT * FROM feedback ORDER BY status='done', id DESC LIMIT 300")]
        for r in rows:
            u = self.db.get_user(r["tg_id"]) or {}
            r["name"] = u.get("nickname") or u.get("first_name") or str(r["tg_id"])
        return JSONResponse({"items": rows})

    async def feedback_update(self, request: Request) -> Response:
        b = await request.json()
        fid = request.path_params["id"]
        row = self.db._one("SELECT * FROM feedback WHERE id=?", (fid,))
        if not row:
            return Response(status_code=404)
        if b.get("status") in ("new", "done"):
            self.db._q("UPDATE feedback SET status=? WHERE id=?", (b["status"], fid))
        reply = str(b.get("reply") or "").strip()[:3000]
        if reply and self.bot.enabled:                      # the answer goes to the author in the bot
            user = self.db.get_user(row["tg_id"])
            await self.bot.send(row["tg_id"], i18n.t("bot.support_reply", i18n.user_lang(user), text=esc(reply)))
            self.db._q("UPDATE feedback SET status='done' WHERE id=?", (fid,))
        return JSONResponse({"ok": True})

    async def default_apps(self, request: Request) -> Response:
        return JSONResponse({"apps": self.db.default_apps()})

    async def set_default_apps(self, request: Request) -> Response:
        known = {a.id for a in catalogue(self.registry)}
        apps = [a for a in ((await request.json()).get("apps") or []) if a in known][:50]
        self.db.kv_set("default_apps", json.dumps(apps))
        self.db.audit(request.state.user["tg_id"], "default_apps", ",".join(apps)[:200])
        return JSONResponse({"ok": True})

    async def prices(self, request: Request) -> Response:
        p, metas, custom = self.db.app_prices(), self.db.store_meta(), {c["id"]: c for c in self.db.custom_apps()}
        lang = i18n.user_lang(request.state.user)
        return JSONResponse({"apps": [{"id": a.id, "icon": a.icon, "icon_url": a.icon_url, "color": a.color, "kind": a.kind, "category": a.category,
                                       "title": title_for(a, lang, a.id) if a.kind in ("link", "static") else a.id[2:] if a.kind == "project" else None,
                                       "meta": metas.get(a.id, {}), "badge": metas.get(a.id, {}).get("badge", DEFAULT_BADGES.get(a.id, "")), "custom": custom.get(a.id), "url": a.url if a.kind == "static" else "",
                                       **{k: p.get(a.id, {}).get(k, d) for k, d in (("buy", 0), ("sub", 0), ("sub_only", 0), ("listed", 1))}}
                                      for a in catalogue(self.registry)],
                             "payments": self.db.payments(100)})

    async def set_price(self, request: Request) -> Response:
        app, b = request.path_params["app"], await request.json()
        if app not in {a.id for a in catalogue(self.registry)}:
            return Response(status_code=404)
        clamp = lambda v: max(0, min(int(v or 0), 10000))   # Telegram: at most 10 000 Stars
        self.db.set_app_price(app, clamp(b.get("buy")), clamp(b.get("sub")), bool(b.get("sub_only")), bool(b.get("listed", True)))
        self.db.audit(request.state.user["tg_id"], "app_price", app, f"buy={b.get('buy')} sub={b.get('sub')}")
        return JSONResponse({"ok": True})

    # --- store pages: promo for the carousel, descriptions per language, screenshots --------
    LANGS = ("en", "pl", "ru", "uk")

    def _per_lang(self, v, n: int) -> dict:
        return {lg: str((v or {}).get(lg, ""))[:n] for lg in self.LANGS if str((v or {}).get(lg, "")).strip()}

    async def set_store_meta(self, request: Request) -> Response:
        app, b = request.path_params["app"], await request.json()
        if app not in {a.id for a in catalogue(self.registry)}:
            return Response(status_code=404)
        old = self.db.store_meta().get(app, {})
        color = str(b.get("color") or "")
        from .apps import BADGES
        meta = {"featured": bool(b.get("featured")), "order": max(0, min(int(b.get("order") or 0), 99)),
                "badge": b.get("badge") if b.get("badge") in BADGES else "",
                "needs": b.get("needs") if b.get("needs") in ("desktop", "phone", "both", "landscape") else "",
                "tab": b.get("tab") if b.get("tab") in ("apps", "games", "business") else "",
                "color": color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else "",
                "promo": {"title": self._per_lang((b.get("promo") or {}).get("title"), 80), "text": self._per_lang((b.get("promo") or {}).get("text"), 200)},
                "desc": self._per_lang(b.get("desc"), 160), "about": self._per_lang(b.get("about"), 3000),
                "shots": [x for x in (b.get("shots") if "shots" in b else old.get("shots", [])) if isinstance(x, str) and self.db.file(x)][:10]}
        self.db.set_store_meta(app, meta)
        self.db.audit(request.state.user["tg_id"], "store_meta", app)
        return JSONResponse({"ok": True, "meta": meta})

    async def add_shot(self, request: Request) -> Response:
        """Upload a screenshot (kept in Telegram like any file, as the owner's) and attach it to the store page."""
        app = request.path_params["app"]
        if app not in {a.id for a in catalogue(self.registry)}:
            return Response(status_code=404)
        body = await request.body()
        if not body or len(body) > 10 * 1024 * 1024:
            return JSONResponse({"error": "too_large"}, status_code=413)
        name = re.sub(r"[^\w.-]", "_", request.query_params.get("name", "shot.jpg"))[:80] or "shot.jpg"
        mime = request.headers.get("content-type", "image/jpeg")
        if not mime.startswith("image/"):
            return JSONResponse({"error": "not_image"}, status_code=400)
        owner = request.state.user["tg_id"]
        try:
            msg = await self.bot.upload(owner, "drive", name, body, mime)
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        row = file_row_from_message(msg, owner, "drive", name, mime, "Store", stored=bool(self.bot.storage_chat))
        if not row:
            return JSONResponse({"error": "telegram"}, status_code=502)
        row["public"] = 1
        self.db.add_file(row)
        meta = self.db.store_meta().get(app, {})
        meta["shots"] = (meta.get("shots") or []) + [row["id"]]
        self.db.set_store_meta(app, meta)
        return JSONResponse({"ok": True, "id": row["id"]})

    async def store_shot(self, request: Request) -> Response:
        f = self.db.file(request.path_params["id"])
        if not f or f["owner"] != request.state.user["tg_id"]:
            return Response(status_code=404)
        try:
            url = await self.bot.file_url(f["tg_file_id"])
        except Exception:  # noqa: BLE001
            return Response(status_code=502)
        async with httpx.AsyncClient(timeout=20) as client:   # never hand the bot token's URL to the browser
            r = await client.get(url)
        return Response(r.content, media_type=f["mime"] or "image/jpeg", headers={"cache-control": "private, max-age=3600"})

    # --- link apps: any web page as an app (opens inside YanOS or in the browser) ------------
    def _custom(self, b: dict) -> dict | None:
        url = safe_url(str(b.get("url") or "")[:500])
        title = self._per_lang(b.get("title"), 40)
        if not url.startswith("https://") or not title:
            return None
        cat = b.get("category") if b.get("category") in ("productivity", "finance", "health", "files", "social", "ai", "web", "apps", "games", "business") else "apps"
        return {"title": title, "icon": str(b.get("icon") or "🔗")[:8], "url": url, "category": cat,
                "open_in": "browser" if b.get("open_in") == "browser" else "frame"}

    async def add_custom_app(self, request: Request) -> Response:
        data = self._custom(await request.json())
        if not data:
            return JSONResponse({"error": "bad_input"}, status_code=400)
        app_id = "x." + (re.sub(r"[^a-z0-9]+", "-", next(iter(data["title"].values())).lower()).strip("-")[:20] or "app") + "-" + secrets.token_hex(2)
        self.db.put_custom_app(app_id, data)
        self.db.audit(request.state.user["tg_id"], "custom_app_add", app_id, data["url"][:100])
        return JSONResponse({"ok": True, "id": app_id})

    async def put_custom_app(self, request: Request) -> Response:
        app_id = request.path_params["id"]
        if not any(c["id"] == app_id and c.get("kind") != "static" for c in self.db.custom_apps()):
            return Response(status_code=404)
        data = self._custom(await request.json())
        if not data:
            return JSONResponse({"error": "bad_input"}, status_code=400)
        self.db.put_custom_app(app_id, data)
        return JSONResponse({"ok": True})

    async def upload_static_app(self, request: Request) -> Response:
        """A ZIP with index.html (+ yanos.json): a new app without a server, or a new version of one (?id=)."""
        from .staticapps import ZIP_LIMIT, AppError, StaticApps
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > ZIP_LIMIT:
                return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            info = StaticApps(self.cfg, self.db).install(bytes(body), request.query_params.get("id") or None, same_id_updates=True)
        except AppError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        self.db.audit(request.state.user["tg_id"], "static_app", info["id"], info["version"])
        return JSONResponse({"ok": True, "id": info["id"], "url": info["url"], "updated": len(info.get("versions", [])) > 1})

    async def rollback_static_app(self, request: Request) -> Response:
        from .staticapps import AppError, StaticApps
        try:
            data = StaticApps(self.cfg, self.db).rollback(request.path_params["id"], str((await request.json()).get("version", "")))
        except AppError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        self.db.audit(request.state.user["tg_id"], "static_app_rollback", request.path_params["id"], data["version"])
        return JSONResponse({"ok": True})

    async def static_app_icon(self, request: Request) -> Response:
        from .staticapps import ICON_LIMIT, AppError, StaticApps
        body = await request.body()
        if len(body) > ICON_LIMIT:
            return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            StaticApps(self.cfg, self.db).set_icon(request.path_params["id"], body, request.headers.get("content-type", "").split(";")[0])
        except AppError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        return JSONResponse({"ok": True})

    async def delete_custom_app(self, request: Request) -> Response:
        from .staticapps import StaticApps
        old = next((c for c in self.db.custom_apps() if c["id"] == request.path_params["id"]), None)
        if old:
            StaticApps(self.cfg, self.db).remove(old)
        self.db.delete_custom_app(request.path_params["id"])
        self.db.audit(request.state.user["tg_id"], "custom_app_delete", request.path_params["id"])
        return JSONResponse({"ok": True})

    # --- one user's apps with checkboxes ------------------------------------------------------
    async def user_apps(self, request: Request) -> Response:
        tg_id = request.path_params["tg_id"]
        if not self.db.get_user(tg_id):
            return Response(status_code=404)
        groups = {g["id"]: g["name"] for g in self.db.groups()}
        mine = set(self.db.user_groups(tg_id))
        owned = self.db.entitlements(tg_id)
        lang = i18n.user_lang(request.state.user)
        out = []
        for a in catalogue(self.registry):
            rules = self.db.access_rules(a.id)
            via = []
            if any(r["kind"] == "all" for r in rules):
                via.append("all")
            via += [f"group:{groups.get(r['target'], '?')}" for r in rules if r["kind"] == "group" and r["target"] in mine]
            personal = any(r["kind"] == "user" and r["target"] == tg_id for r in rules)
            ent = owned.get(a.id)
            out.append({"id": a.id, "icon": a.icon, "color": a.color, "kind": a.kind,
                        "title": title_for(a, lang, a.id) if a.kind in ("link", "static") else a.id[2:] if a.kind == "project" else None,
                        "via": via, "personal": personal,
                        "owned": {"kind": ent["kind"], "until": ent["until"], "gift": bool(ent["granted_by"])} if ent else None})
        return JSONResponse({"apps": out, "installed": self.db.installed(tg_id)})

    async def set_user_apps(self, request: Request) -> Response:
        """Tick apps for one person: grant = personal access forever (or a gift for N days), revoke = take both away."""
        tg_id, b = request.path_params["tg_id"], await request.json()
        if not self.db.get_user(tg_id) or tg_id == self.cfg.owner_id:
            return Response(status_code=404)
        known = {a.id for a in catalogue(self.registry)}
        term = str(b.get("term") or "forever")
        actor = request.state.user["tg_id"]
        for app in [x for x in b.get("grant") or [] if x in known]:
            if term == "forever":
                self.db.user_rule(app, tg_id, True)
            elif term.isdigit() and 0 < int(term) <= 3650:
                self.db.grant(tg_id, app, "gift", int(time.time()) + int(term) * 86400, charge_id="gift", by=actor)
            self.db.install(tg_id, app)
        for app in [x for x in b.get("revoke") or [] if x in known]:
            self.db.user_rule(app, tg_id, False)
            self.db.revoke(tg_id, app)
            self.db.uninstall(tg_id, app)
        self.db.audit(actor, "user_apps", str(tg_id), f"+{len(b.get('grant') or [])} -{len(b.get('revoke') or [])} {term}")
        return JSONResponse({"ok": True})

    async def user_owned(self, request: Request) -> Response:
        return JSONResponse({"items": self.db.user_entitlements_all(request.path_params["tg_id"])})

    async def user_grant(self, request: Request) -> Response:
        """Give an app for free: forever, or as a subscription for N days; or take it away."""
        tg_id, b = request.path_params["tg_id"], await request.json()
        app, term = str(b.get("app", "")), str(b.get("term", "forever"))
        if not self.db.get_user(tg_id) or app not in {a.id for a in catalogue(self.registry)}:
            return Response(status_code=404)
        actor = request.state.user["tg_id"]
        if term == "revoke":
            self.db.revoke(tg_id, app)
            self.db.uninstall(tg_id, app)
        elif term == "forever":
            self.db.grant(tg_id, app, "buy", None, charge_id="gift", by=actor)
            self.db.install(tg_id, app)
        elif term.isdigit() and 0 < int(term) <= 3650:
            self.db.grant(tg_id, app, "gift", int(time.time()) + int(term) * 86400, charge_id="gift", by=actor)
            self.db.install(tg_id, app)
        else:
            return Response(status_code=400)
        self.db.audit(actor, "app_grant", f"{tg_id}:{app}", term)
        return JSONResponse({"ok": True})

    async def storage_migrate(self, request: Request) -> Response:
        if not self.bot.storage_chat:
            return JSONResponse({"error": "no_storage"}, status_code=400)
        n = await self.bot.migrate_files_to_storage()
        self.db.audit(request.state.user["tg_id"], "storage_migrate", "", f"copied={n}")
        return JSONResponse({"ok": True, "copied": n})

    async def overview(self, request: Request) -> Response:
        externals = []
        for e in self.cfg.externals:
            externals.append({"unit": e.unit, "title": e.title, "url": e.url, **self._unit_view(e.unit),
                              "health": self.metrics.health.get(e.unit)})
        return JSONResponse({
            "system": self.metrics.system,
            "projects": [self._project_view(p) for p in self.registry.all()],
            "external": externals,
            "core": {u: self._unit_view(u) for u in ("yanos-core.service", "cloudflared-yanos.service")},
            "pending": self.db.count_pending(),
            "sites_pending": len(self.db.sites("pending")),
            "dev_pending": len(self.devs.submissions(status="pending")) if self.devs else 0,
            "units": self._units(),
            "release": read_releases(self.cfg.releases_file).get("current", ""),
        })

    async def history(self, request: Request) -> Response:
        span = request.query_params.get("span", "1h")
        return JSONResponse({"span": span, "points": self.metrics.history(span)})

    async def project(self, request: Request) -> Response:
        p = self.registry.get(request.path_params["name"])
        return JSONResponse(self._project_view(p)) if p else Response(status_code=404)

    async def project_developer(self, request: Request) -> Response:
        """Which developers look after a project (they see its visitors and its process under For developers)."""
        p = self.registry.get(request.path_params["name"])
        if not p or not self.devs:
            return Response(status_code=404)
        ids = [int(x) for x in (await request.json()).get("developers", []) if str(x).lstrip("-").isdigit()]
        self.devs.set_project_devs(f"p.{p.name}", [t for t in ids if self.devs.is_dev(t)])
        self.db.audit(request.state.user["tg_id"], "project_devs", p.name, str(ids)[:100])
        return JSONResponse({"ok": True})

    async def project_key(self, request: Request) -> Response:
        """An external service checks who comes from YanOS with this key (X-YanOS-User); its owner puts it in its config.
        Projects YanOS runs get the key in their environment by themselves, so only external ones show it."""
        p = self.registry.get(request.path_params["name"])
        if not p or p.type != "external":
            return Response(status_code=404)
        self.db.audit(request.state.user["tg_id"], "project_key", p.name)
        return JSONResponse({"key": project_key(self.cfg.master_key, p.name).hex(), "header": USER_HEADER}, headers={"cache-control": "no-store"})

    async def project_logs(self, request: Request) -> Response:
        p = self.registry.get(request.path_params["name"])
        if not p or not p.has_process:
            return Response(status_code=404)
        lines = int(request.query_params.get("lines", "200") or 200)
        return JSONResponse({"text": await self.ctl.logs(p.name, lines)})

    async def project_action(self, request: Request) -> Response:
        p, action = self.registry.get(request.path_params["name"]), request.path_params["action"]
        if not p or not p.has_process or action not in ("start", "stop", "restart"):
            return Response(status_code=404)
        code, out = await self.ctl.action(p.name, action)
        self.db.audit(request.state.user["tg_id"], f"project_{action}", p.name, f"admin exit={code}")
        return JSONResponse({"ok": code == 0, "output": out}, status_code=200 if code == 0 else 500)

    async def core_logs(self, request: Request) -> Response:
        lines = int(request.query_params.get("lines", "200") or 200)
        return JSONResponse({"text": await self.ctl.core_logs(lines)})

    async def users(self, request: Request) -> Response:
        devs = set(self.devs.developers()) if self.devs else set()
        users = [dict(u, groups=self.db.user_groups(u["tg_id"]), developer=u["tg_id"] in devs) for u in self.db.list_users()
                 if u["tg_id"] != self.cfg.owner_id]
        return JSONResponse({"users": users, "groups": self.db.groups()})

    # --- groups & access ----------------------------------------------------------------
    async def groups(self, request: Request) -> Response:
        return JSONResponse({"groups": self.db.groups()})

    async def group_create(self, request: Request) -> Response:
        name = str((await request.json()).get("name", "")).strip()
        if not name:
            return Response(status_code=400)
        try:
            gid = self.db.create_group(name, len(self.db.groups()) % 7)
        except Exception:  # duplicate name
            return JSONResponse({"error": "exists"}, status_code=409)
        self.db.audit(request.state.user["tg_id"], "group_create", name)
        return JSONResponse({"id": gid})

    async def group_update(self, request: Request) -> Response:
        self.db.rename_group(request.path_params["gid"], str((await request.json()).get("name", "")))
        return JSONResponse({"ok": True})

    async def group_delete(self, request: Request) -> Response:
        self.db.delete_group(request.path_params["gid"])
        self.db.audit(request.state.user["tg_id"], "group_delete", str(request.path_params["gid"]))
        return JSONResponse({"ok": True})

    async def group_member(self, request: Request) -> Response:
        b = await request.json()
        self.db.set_member(request.path_params["gid"], int(b["tg_id"]), bool(b.get("member", True)))
        return JSONResponse({"ok": True})

    async def access(self, request: Request) -> Response:
        rules = self.db.access_rules()
        vis, gets = self.db.visibility_rules(), self.db.acquire_rules()
        apps = [{"id": a.id, "icon": a.icon, "color": a.color, "kind": a.kind, "title": title_for(a, "ru", a.id) if a.kind in ("link", "static") else "",
                 "rules": [{"kind": r["kind"], "target": r["target"]} for r in rules if r["app"] == a.id],
                 "visible": [{"kind": r["kind"], "target": r["target"]} for r in vis if r["app"] == a.id],
                 "acquire": [{"kind": r["kind"], "target": r["target"]} for r in gets if r["app"] == a.id]}
                for a in catalogue(self.registry)]
        users = [{"tg_id": u["tg_id"], "name": " ".join(x for x in (u["first_name"], u["last_name"]) if x),
                  "username": u["username"]} for u in self.db.list_users("approved") if u["tg_id"] != self.cfg.owner_id]
        return JSONResponse({"apps": apps, "groups": self.db.groups(), "users": users})

    async def access_set(self, request: Request) -> Response:
        app = request.path_params["app"]
        if app not in {a.id for a in catalogue(self.registry)}:
            return Response(status_code=404)
        body = await request.json()

        def parse(items):
            return [(r["kind"], 0 if r["kind"] == "all" else int(r.get("target", 0))) for r in items or [] if r.get("kind") in ("all", "group", "user")]
        if "rules" in body:                       # who may USE the app (free for them)
            rules = parse(body["rules"])
            self.db.set_access(app, rules)
            self.db.audit(request.state.user["tg_id"], "access_set", app, str(rules)[:200])
        if "acquire" in body:                     # who may GET it (buy it, or take a free one onto the account)
            acq = parse(body["acquire"])
            self.db.set_acquire(app, acq)
            self.db.audit(request.state.user["tg_id"], "acquire_set", app, str(acq)[:200])
        if "visible" in body:                     # who SEES it in the store (can buy it if it has a price)
            vis = parse(body["visible"])
            self.db.set_visibility(app, vis)
            self.db.audit(request.state.user["tg_id"], "visibility_set", app, str(vis)[:200])
        return JSONResponse({"ok": True})

    async def invites(self, request: Request) -> Response:
        return JSONResponse({"invites": [dict(i, link=f"https://t.me/{self.cfg.bot_username}?start=inv_{i['code']}")
                                         for i in self.db.invites()], "groups": self.db.groups()})

    async def invite_create(self, request: Request) -> Response:
        b = await request.json()
        code = new_token(9)
        uses = max(1, min(int(b.get("uses") or 1), 100))
        days = max(1, min(int(b.get("days") or 7), 90))
        self.db.create_invite(code, int(b["group_id"]) if b.get("group_id") else None, uses, days * 86400,
                              request.state.user["tg_id"])
        return JSONResponse({"code": code, "link": f"https://t.me/{self.cfg.bot_username}?start=inv_{code}"})

    async def invite_delete(self, request: Request) -> Response:
        self.db.delete_invite(request.path_params["code"])
        return JSONResponse({"ok": True})

    # --- personal sites -------------------------------------------------------------------
    async def sites(self, request: Request) -> Response:
        out = []
        for st in self.db.sites():
            u = self.db.get_user(st["owner"]) or {}
            out.append({"slug": st["slug"], "status": st["status"], "owner": st["owner"],
                        "name": " ".join(x for x in (u.get("real_first"), u.get("real_last")) if x) or u.get("first_name", ""),
                        "published": bool(st["published"]), "url": f"https://{st['slug']}.{self.cfg.domain}/",
                        "updated_at": st["updated_at"]})
        return JSONResponse({"sites": out})

    async def site_action(self, request: Request) -> Response:
        slug, action = request.path_params["slug"], request.path_params["action"]
        if action in ("approve", "reject"):
            ok = await self.bot.site_decide(request.state.user["tg_id"], slug, action == "approve")
        elif action == "disable":
            ok = bool(self.db.site(slug))
            self.db.set_site_status(slug, "disabled")
            self.db.audit(request.state.user["tg_id"], "site_disabled", slug)
        else:
            return Response(status_code=404)
        return JSONResponse({"ok": ok})

    async def user_decision(self, request: Request) -> Response:
        tg_id, decision = request.path_params["tg_id"], request.path_params["decision"]
        mapping = {"approve": "a", "reject": "r", "block": "b", "unblock": "u"}
        if decision not in mapping or tg_id == self.cfg.owner_id or not self.db.get_user(tg_id):
            return Response(status_code=404)
        status = await self.bot.decide(request.state.user["tg_id"], tg_id, mapping[decision])
        return JSONResponse({"ok": True, "status": status})

    async def android_releases(self, request: Request) -> Response:
        from . import android_dl
        root = self.cfg.data_dir / "android"
        return JSONResponse({"apps": [{"id": a, "title": android_dl.TITLES.get(a, a), "latest": android_dl.latest(root, a),
                                       "history": android_dl.history(root, a),
                                       "has_token": bool(self.db.kv_get(android_dl.token_key(a)))} for a in android_dl.APPS]})

    async def release_token(self, request: Request) -> Response:
        """A new upload token for one Android app (the old one stops working); shown once, kept only as a hash."""
        from . import android_dl
        app = request.path_params["app"]
        if app not in android_dl.APPS:
            return Response(status_code=404)
        token = new_token()
        self.db.kv_set(android_dl.token_key(app), hash_token(token))
        self.db.audit(request.state.user["tg_id"], "release_token", app)
        return JSONResponse({"token": token})

    async def releases(self, request: Request) -> Response:
        return JSONResponse(read_releases(self.cfg.releases_file))

    async def release_action(self, request: Request) -> Response:
        action = request.path_params["action"]
        if action not in ("update", "rollback"):
            return Response(status_code=404)
        code, out = await (self.ctl.update_now() if action == "update" else self.ctl.rollback())
        self.db.audit(request.state.user["tg_id"], f"release_{action}", "", f"admin exit={code}")
        return JSONResponse({"ok": code == 0, "output": out}, status_code=200 if code == 0 else 500)

    async def audit(self, request: Request) -> Response:
        return JSONResponse({"items": self.db.recent_audit(100)})


async def index(request: Request) -> Response:
    from .launcher import VERSION
    page = (WEB / "admin" / "index.html").read_text(encoding="utf-8").replace("__V__", VERSION)
    return HTMLResponse(page, headers={"cache-control": "no-store"})
