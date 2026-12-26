"""Launcher API (app.<domain>): profile, app catalogue, built-in modules' data, AI, files, personal site.

Every endpoint needs an approved user (session on this host). State changes need the X-YanOS header and a
same-origin Origin. Modules can only reach their own data (per user, per app) and only if the owner gave access.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import base64
import json
import logging
import re
import secrets
import time
from pathlib import Path

import httpx
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from . import ai, assistant, calfeed, crypto, help as helpdocs, i18n, sites, wordmark
from .apps import can_use, catalogue, store as store_list, title_for, visible
from .auth import Auth, client_ip, origin_ok, request_host
from .bot import Bot
from .chat import Chat
from .config import Config
from .filecache import FileCache
from .tgstream import TgStream
from .library import Library
from .invites import Invites
from .notices import Notices
from .blockpost import Blockpost
from .duel import Duel
from .realms import Realms
from .albums import Albums
from .org import Org
from .games import GAMES, Games
from .devs import Devs
from .insights import Insights
from .mailbox import MailBox
from .staticapps import SDK
from .db import DB
from .files import file_row_from_message as _file_row_from_message, file_view as _file_view
from .projects import Registry, read_releases
from .security import hash_token, new_token, project_key, sign_user

WEB = Path(__file__).parent / "web"
DOC_LIMIT = 64 * 1024
DOCS_PER_APP = 5000
FILE_LIMIT = 20 * 1024 * 1024          # Bot API download limit
PART = 19 * 1024 * 1024                # Storage+: a big file is kept in Telegram as parts of this size
PLUS_LIMIT = 2 * 1024 ** 3             # Storage+: up to 2 GB per file
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
COLL_RE = re.compile(r"^[a-z][a-z0-9_]{0,30}$")
DOC_APPS = {"jobs", "studio", "todo", "notes", "calendar", "links", "calories", "music", "drive", "finance", "sport", "assistant", "books", "gallery", "work", "spider", "match3", "jani", "video", "shadow"}
OPEN_DOC_APPS = {"prefs"}  # personal settings (appearance, tab bar): every approved user, no app access needed


class Launcher:
    def __init__(self, cfg: Config, db: DB, auth: Auth, registry: Registry, bot: Bot):
        self.cfg, self.db, self.auth, self.registry, self.bot = cfg, db, auth, registry, bot
        t0, marks = time.monotonic(), []

        def step(name):                                   # a slow start shows where it waits (yanos-update gives 45 s)
            marks.append(f"{name} {time.monotonic() - t0:.1f}")
        self._ai_hits: dict[int, list[float]] = {}
        self._support_hits: dict[int, list[float]] = {}
        self._big: dict[str, dict] = {}        # Storage+ uploads in progress (one part per request: Cloudflare caps a request at 100 MB)
        self.chat = Chat(db, bot, auth.is_owner, self._app_ok)
        self.cache = FileCache(cfg.data_dir / "cache" / "files")
        self.tgstream = TgStream(bot)                      # big files (Drive+) straight from Telegram, by byte range
        step("cache")
        self.mail = MailBox(cfg, db, bot, self.cache, self._app_ok)
        self.library = Library(db, bot, self.cache, self._app_ok)
        step("mail+library")
        self.invites = Invites(db, bot, self.chat, self._app_ok)
        self.albums = Albums(db, bot, self.chat, self._app_ok)
        from .studio_bridge import StudioBridge
        self.studio_bridge = StudioBridge(self)    # the Studio extension and AI agents, by token
        self.notices = Notices(db, self._app_ok)
        self.devs = Devs(cfg, db, bot, self.notices, auth.is_owner)
        step("devs")
        if bot:
            bot.dev_decide, bot.dev_grant = self.devs.decide, self.devs.grant_from_bot
        self.org = Org(db, bot, self.chat, cfg, auth.is_owner)
        for m in (self.chat, self.invites, self.albums, self.org):
            m.notify = self.notices.add                                # invitations also go to the bell
        step("org")             # the "new version" notice is written after the start (app.YanOS.lifespan): a write here
                                # once waited ~50 s for the SD card while the updater restarted the games, and the release
                                # missed its health check
        self.games = Games(db, self._app_ok, lambda: [a.id for a in catalogue(registry) if a.category == "games" and a.id not in GAMES])
        self.realms = Realms(db, self.games, self._app_ok, self.notices.add)
        self.duel = Duel(auth, lambda uid, user: can_use(db, "shadow", uid, auth.is_owner(user)), self.games)
        self.blockpost = Blockpost(db, auth, lambda uid, user: can_use(db, "blockpost", uid, auth.is_owner(user)), self.games)
        self.blockpost.remote, self.blockpost.remote_http = self.game_bridge("blockpost")
        self.duel.remote = self.game_bridge("shadow")[0]
        self.realms.remote_http = self.game_bridge("realms")[1]
        step("games")
        self.chat.cache, self.chat.library = self.cache, self.library
        self.chat.ai = lambda uid, system, msgs, js=False: self._call_ai(uid, None, system, msgs, json_mode=js, max_tokens=900)
        bot.reply_hooks += [self.chat.on_reply, self.mail.on_reply]       # answers to notifications, straight from Telegram
        if time.monotonic() - t0 > 3:
            logging.getLogger("yanos.launcher").warning("slow launcher start: %s", ", ".join(marks))

    @property
    def host(self) -> str:
        return self.cfg.launcher

    def routes(self) -> list[Route]:
        r = [
            Route("/api/me", self.me), Route("/api/me", self.update_me, methods=["PUT"]),
            Route("/api/apps", self.apps), Route("/api/apps/order", self.order, methods=["POST"]),
            Route("/api/apps/{app}/usage", self.app_usage),
            Route("/api/apps/{app}/{action:str}", self.app_action, methods=["POST"]),
            Route("/api/store", self.store), Route("/api/store/shot/{id}", self.store_shot),
            Route("/api/store/payments", self.store_payments), Route("/api/store/{app}/invoice", self.store_invoice, methods=["POST"]),
            Route("/api/store/{app}/renewal", self.store_renewal, methods=["POST"]),
            Route("/api/store/{app}/get", self.store_get, methods=["POST"]),
            Route("/api/sso", self.sso, methods=["POST"]),
            Route("/api/docs/{app}/{coll}", self.list_docs), Route("/api/docs/{app}/{coll}", self.create_doc, methods=["POST"]),
            Route("/api/docs/{app}/{coll}/{id}", self.put_doc, methods=["PUT"]),
            Route("/api/docs/{app}/{coll}/{id}", self.delete_doc, methods=["DELETE"]),
            Route("/api/ai/providers", self.ai_providers), Route("/api/ai/keys", self.ai_keys),
            Route("/api/ai/keys", self.ai_add_key, methods=["POST"]),
            Route("/api/ai/keys/{name}/default", self.ai_default, methods=["POST"]),
            Route("/api/ai/keys/{name}", self.ai_delete, methods=["DELETE"]),
            Route("/api/ai/keys/{name}/test", self.ai_test, methods=["POST"]),
            Route("/api/ai/keys/{name}/models", self.ai_key_models),
            Route("/api/ai/keys/{name}", self.ai_update_key, methods=["PUT"]),
            Route("/api/ai/models", self.ai_models, methods=["POST"]),
            Route("/api/ai/chat", self.ai_chat, methods=["POST"]),
            Route("/api/assistant/chat", self.assistant_chat, methods=["POST"]),
            Route("/api/calories/estimate", self.calories_estimate, methods=["POST"]),
            Route("/api/gallery/describe", self.gallery_describe, methods=["POST"]),
            Route("/api/studio/generate", self.studio_generate, methods=["POST"]),
            Route("/api/jobs/search", self.jobs_search),
            Route("/api/browser/ticket", self.browser_ticket, methods=["POST"]),
            Route("/api/browser/save", self.browser_save, methods=["POST"]), Route("/api/browser/jobs", self.browser_jobs),
            Route("/api/files/{id}/cover", self.set_cover, methods=["PUT"]),
            Route("/api/files", self.list_files), Route("/api/files", self.upload, methods=["POST"]),
            Route("/api/files/big", self.big_start, methods=["POST"]),
            Route("/api/drive/upload-mode", self.upload_mode, methods=["POST"]),
            Route("/api/push", self.push_info), Route("/api/push/mode", self.push_mode, methods=["PUT"]),
            Route("/api/push/subscribe", self.push_subscribe, methods=["POST"]), Route("/api/push/unsubscribe", self.push_unsubscribe, methods=["POST"]),
            Route("/api/push/test", self.push_test, methods=["POST"]),
            Route("/api/files/big/{id}/{n:int}", self.big_part, methods=["PUT"]),
            Route("/api/files/big/{id}/done", self.big_done, methods=["POST"]),
            Route("/api/files/{id}/content", self.file_content),
            Route("/api/files/{id}/warm", self.file_warm, methods=["POST"]),
            Route("/api/files/{id}/cover", self.file_cover),
            Route("/api/files/{id}/thumb", self.file_thumb),
            Route("/api/files/{id}", self.update_file, methods=["PATCH"]),
            Route("/api/files/{id}", self.delete_file, methods=["DELETE"]),
            Route("/api/files/{id}/send", self.send_file, methods=["POST"]),
            Route("/api/files/{id}/keep", self.keep_file, methods=["POST"]),
            Route("/api/folders/rename", self.rename_folder, methods=["POST"]),
            Route("/api/site", self.site), Route("/api/site/request", self.site_request, methods=["POST"]),
            Route("/api/site/draft", self.site_save, methods=["PUT"]), Route("/api/site/publish", self.site_publish, methods=["POST"]),
            Route("/api/site/posts", self.site_post_save, methods=["POST"]),
            Route("/api/site/posts/{id}", self.site_post_delete, methods=["DELETE"]),
            Route("/api/site/stats", self.site_stats),
            Route("/api/site/render", self.site_render, methods=["POST"]),
            Route("/api/site/media", self.site_media, methods=["POST"]),
            Route("/api/support", self.support, methods=["POST"]),
            Route("/api/help", self.help),
            Route("/api/calendar/feed", self.calendar_feed, methods=["POST"]),
            Route("/api/rates", self.rates),
            Route("/api/build", self.build),
        ]
        return [Route(x.path, self._guard(x.endpoint), methods=x.methods) for x in r] + self.chat.routes(self._guard) + self.invites.routes(self._guard) + self.notices.routes(self._guard) + self.blockpost.routes(self._guard) + self.duel.routes() + self.realms.routes(self._guard) + self.albums.routes(self._guard) + self.org.routes(self._guard) + self.games.routes(self._guard) + self.devs.launcher_routes(self._guard) + \
            self.mail.routes(self._guard) + self.library.routes(self._guard) + SDK(self.db, self._app_ok).routes(self._guard, self.cfg.master_key) + \
            Insights(self.db, self.bot, self.registry, self._app_ok).routes(self._guard) + \
            self.studio_bridge.routes(self._guard) + self.studio_bridge.public_routes() + [
            Route("/site-preview", self._guard(self.site_preview)),
            Route("/terms", self.terms),
            Route("/install", self.install_page),
            Route("/sw.js", self.service_worker),
            Route("/manifest.webmanifest", self.manifest),
            Route("/cal/{token}.ics", self.calendar_ics),
        ]

    def _guard(self, handler):
        async def wrapped(request: Request) -> Response:
            user = self.auth.current_user(request)
            if not user:
                return Response(status_code=401)
            if request.method != "GET" and (request.headers.get("x-yanos") != "1" or not origin_ok(request)):
                return Response(status_code=403)
            request.state.user = user
            request.state.owner = self.auth.is_owner(user)
            if not user.get("_audit_by"):
                self.chat.touch(user["tg_id"])          # "online" in chats (written at most every 30 s)
            if user.get("_audit_by") and request.method != "GET":
                return JSONResponse({"error": "support_mode_read_only"}, status_code=403)
            return await handler(request)
        return wrapped

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    # --- games that run as their own projects (gamehost.py) ---------------------------------------
    proxy = None                                     # the app's Proxy, set by YanOS

    def game_project(self, app: str):
        """The project running this built-in game's server, if there is one (projects/<game>/yanos.toml: app = "<game>")."""
        for p in self.registry.all():
            if p.type == "web" and p.port and p.extra.get("app") == app:
                return p
        return None

    def game_header(self, p, user: dict, player: dict | None) -> str:
        return sign_user(project_key(self.cfg.master_key, p.name),
                         {"id": user["tg_id"], "name": user.get("first_name", ""), "lang": i18n.user_lang(user),
                          "role": "owner" if self.auth.is_owner(user) else "member",
                          "nick": (player or {}).get("nick", ""), "avatar": (player or {}).get("avatar", "")})

    async def game_up(self, p) -> bool:
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection("127.0.0.1", p.port), 0.6)
            w.close()
            return True
        except (OSError, asyncio.TimeoutError):
            return False

    def game_bridge(self, app: str):
        """(ws, http) hooks for a game: through to its project when it is up, else None (the game runs in the core)."""
        async def ws(socket, user, player) -> bool:
            p = self.game_project(app)
            if not p or not self.proxy or not await self.game_up(p):
                return False
            await self.proxy.websocket(socket, p, self.game_header(p, user, player), socket.headers.get("cf-connecting-ip", ""), request_host(socket.scope))
            return True

        async def http(request: Request):
            p = self.game_project(app)
            if not p or not self.proxy or not await self.game_up(p):
                return None
            return await self.proxy.http(request, p, self.game_header(p, request.state.user, self.games.player(request.state.user["tg_id"])),
                                         client_ip(request), request_host(request))
        return ws, http

    def _app_ok(self, request: Request, app: str) -> bool:
        return can_use(self.db, app, self._uid(request), request.state.owner)

    # --- profile -----------------------------------------------------------------------
    async def me(self, request: Request) -> Response:
        uid = self._uid(request)
        u = self.db.get_user(uid)
        yid = self.db.ensure_yanos_id(uid)
        site = self.db.site_by_owner(uid)
        groups = {g["id"]: g["name"] for g in self.db.groups()}
        return JSONResponse({
            "tg_id": uid, "yanos_id": yid, "first_name": u["first_name"], "last_name": u["last_name"],
            "username": u["username"], "real_first": u.get("real_first", ""), "real_last": u.get("real_last", ""),
            "nickname": u.get("nickname") or u["first_name"], "bio": u.get("bio", ""),
            "lang": i18n.user_lang(u), "lang_pref": u.get("lang_pref", ""), "langs": i18n.NAMES,
            "is_owner": request.state.owner, "is_dev": self.devs.is_dev(uid), "groups": [groups[g] for g in self.db.user_groups(uid) if g in groups],
            "bot": self.cfg.bot_username, "domain": self.cfg.domain,
            "audit": bool(request.state.user.get("_audit_by")), "admin_url": self.cfg.admin_url if request.state.user.get("_audit_by") or request.state.owner else "",
            "site": {"slug": site["slug"], "status": site["status"], "published": bool(site["published"])} if site else None,
            "suggested_slug": sites.make_slug(u.get("real_first", ""), u.get("real_last", "")),
            "version": {"release": read_releases(self.cfg.releases_file).get("current") or "dev"},   # no runtime details: they only help attackers
        })

    async def update_me(self, request: Request) -> Response:
        body = await _json(request)
        fields = {}
        for k, n in (("real_first", 40), ("real_last", 40), ("nickname", 32), ("bio", 300)):
            if k in body:
                fields[k] = str(body[k] or "").strip()[:n]
        if "lang_pref" in body:
            fields["lang_pref"] = body["lang_pref"] if body["lang_pref"] in i18n.LANGS else ""
        self.db.update_profile(self._uid(request), **fields)
        return await self.me(request)

    # --- apps --------------------------------------------------------------------------
    async def apps(self, request: Request) -> Response:
        uid, owner = self._uid(request), request.state.owner
        vis = visible(self.db, self.registry, uid, owner)
        ids = {a.id for a in vis}
        installed = [a for a in self.db.installed(uid) if a in ids]
        if not installed and not self.db.kv_get(f"seeded:{uid}"):
            for a in vis:
                self.db.install(uid, a.id)  # first visit: everything available goes to the home screen
            self.db.kv_set(f"seeded:{uid}", "1")
            installed = [a.id for a in vis]
        lang = i18n.user_lang(request.state.user)
        served = {p.extra.get("app") for p in self.registry.all() if p.extra.get("app")}      # games with their own server process
        return JSONResponse({"apps": [{"id": a.id, "icon": a.icon, "icon_url": a.icon_url, "color": a.color, "kind": a.kind, "url": a.url,
                                       "category": a.category, "installed": a.id in installed, "needs": a.needs, "server": a.id in served, "credits": a.credits,
                                       **({"title": title_for(a, lang, a.id), "open_in": a.open_in} if a.kind in ("link", "static") else {})} for a in vis],
                             "home": installed, "is_owner": owner})

    async def app_action(self, request: Request) -> Response:
        app, action = request.path_params["app"], request.path_params["action"]
        if action not in ("install", "uninstall") or not self._app_ok(request, app):
            return Response(status_code=404)
        uid = self._uid(request)
        (self.db.install if action == "install" else self.db.uninstall)(uid, app)
        if action == "uninstall" and (await _json(request)).get("purge"):
            for fid in self.db.purge_app(app, uid):
                self.cache.drop(fid)
            static = self._static_app(app)
            if static and getattr(self, "appdata", None):     # its files on the app's own address too (puter.fs)
                self.appdata.purge(static, uid)
            self.db.audit(uid, "app_purge", app)
        return JSONResponse({"ok": True})

    async def app_usage(self, request: Request) -> Response:
        app = request.path_params["app"]
        if not self._app_ok(request, app):
            return Response(status_code=404)
        usage = dict(self.db.app_usage(app, self._uid(request)))
        static = self._static_app(app)
        if static and getattr(self, "appdata", None):
            n, size = self.appdata.person_usage(static, self._uid(request))
            usage["files"], usage["bytes"] = usage.get("files", 0) + n, usage.get("bytes", 0) + size
        return JSONResponse(usage)

    def _static_app(self, app_id: str) -> dict | None:
        return next((c for c in self.db.custom_apps() if c["id"] == app_id and c.get("kind") == "static"), None)

    async def store(self, request: Request) -> Response:
        return JSONResponse({"apps": store_list(self.db, self.registry, self._uid(request), request.state.owner,
                                                i18n.user_lang(request.state.user))})

    async def help(self, request: Request) -> Response:
        """Help articles in the user's language: YanOS itself and the apps this person can use."""
        return JSONResponse({"articles": helpdocs.articles(i18n.user_lang(request.state.user), lambda app: self._app_ok(request, app))})

    async def store_payments(self, request: Request) -> Response:
        """The user's own purchases and renewals for Telegram Stars (newest first)."""
        return JSONResponse({"items": self.db.user_payments(self._uid(request))})

    async def store_shot(self, request: Request) -> Response:
        """A screenshot of a store page (any signed-in user; only files the owner attached to a store page)."""
        fid = request.path_params["id"]
        if not any(fid in (m.get("shots") or []) for m in self.db.store_meta().values()):
            return Response(status_code=404)
        f = self.db.file(fid)
        if not f:
            return Response(status_code=404)
        try:
            path = await self.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))
        except Exception:  # noqa: BLE001
            return Response(status_code=502)
        return FileResponse(path, media_type=f["mime"] or "image/jpeg", headers={"cache-control": "private, max-age=86400"})

    async def store_invoice(self, request: Request) -> Response:
        """A Telegram Stars invoice link for buying (once, forever) or subscribing (30 days, renews) to an app."""
        app, uid = request.path_params["app"], self._uid(request)
        kind = (await _json(request)).get("kind")
        item = next((x for x in store_list(self.db, self.registry, uid, request.state.owner) if x["id"] == app), None)
        if kind not in ("buy", "sub") or not item or item["state"] != "buy" or not item["price"][kind]:
            return JSONResponse({"error": "not_for_sale"}, status_code=400)
        lang = i18n.user_lang(request.state.user)
        title = item["title"] or i18n.t(f"app.{app}.title", lang)
        desc = item["description"] or i18n.t(f"app.{app}.desc", lang)
        try:
            link = await self.bot.invoice_link(uid, app, kind, item["price"][kind], title, desc)
        except Exception as e:   # BotError: Telegram refused
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        return JSONResponse({"link": link})

    async def store_get(self, request: Request) -> Response:
        """Take a free app onto my account (when the owner lets me get it); the owner can take it back later."""
        uid, app = self._uid(request), request.path_params["app"]
        a = next((x for x in store_list(self.db, self.registry, uid, request.state.owner, i18n.user_lang(request.state.user)) if x["id"] == app), None)
        if not a or a["state"] != "get":
            return JSONResponse({"error": "not_available"}, status_code=403)
        self.db.grant(uid, app, "free", None, charge_id="free")
        self.db.install(uid, app)
        self.db.audit(uid, "store_get", app)
        return JSONResponse({"ok": True})

    async def store_renewal(self, request: Request) -> Response:
        """Stop (or resume) the automatic renewal of a Stars subscription; access stays until the paid date."""
        app, uid = request.path_params["app"], self._uid(request)
        cancel = bool((await _json(request)).get("cancel", True))
        ent = next((e for e in self.db.user_entitlements_all(uid) if e["app"] == app and e["kind"] == "sub" and e["charge_id"]), None)
        if not ent:
            return Response(status_code=404)
        try:
            await self.bot.cancel_subscription(uid, ent["charge_id"], cancel)
        except Exception as e:
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        self.db.set_sub_canceled(uid, app, cancel)
        return JSONResponse({"ok": True})

    async def order(self, request: Request) -> Response:
        apps = [a for a in (await _json(request)).get("apps", []) if isinstance(a, str)][:100]
        self.db.reorder(self._uid(request), apps)
        return JSONResponse({"ok": True})

    async def sso(self, request: Request) -> Response:
        """One-time link that logs the user into another YanOS host (admin, a project) without a new login."""
        target = str((await _json(request)).get("target", ""))
        uid = self._uid(request)
        if target == "admin":
            if not request.state.owner:
                return Response(status_code=404)
            host = self.cfg.admin_host
        elif target.startswith("p."):
            p = self.registry.get(target[2:])
            if not p or not p.serves_http or not self._app_ok(request, target):
                return Response(status_code=404)
            host = f"{p.subdomain}.{self.cfg.domain}"
        else:
            return Response(status_code=404)
        token = new_token()
        self.db.create_sso(hash_token(token), uid, host)
        return JSONResponse({"url": f"https://{host}/_yanos/auth/sso?t={token}"})

    # --- docs ------------------------------------------------------------------------
    def _doc_target(self, request: Request) -> tuple[str, str] | None:
        app, coll = request.path_params["app"], request.path_params["coll"]
        if not COLL_RE.match(coll):
            return None
        if app in OPEN_DOC_APPS:
            return app, coll
        if app not in DOC_APPS or not self._app_ok(request, app):
            return None
        return app, coll

    async def list_docs(self, request: Request) -> Response:
        t = self._doc_target(request)
        if not t:
            return Response(status_code=404)
        rows = self.db.docs(t[0], self._uid(request), t[1])
        return JSONResponse({"items": [{"id": r["id"], **json.loads(r["data"]), "_created": r["created_at"],
                                        "_updated": r["updated_at"]} for r in rows]})

    async def create_doc(self, request: Request) -> Response:
        t = self._doc_target(request)
        if not t:
            return Response(status_code=404)
        if self.db.count_docs(t[0], self._uid(request)) >= DOCS_PER_APP:
            return JSONResponse({"error": "limit"}, status_code=413)
        return await self._write_doc(request, t, secrets.token_urlsafe(9))

    async def put_doc(self, request: Request) -> Response:
        t = self._doc_target(request)
        if not t or not ID_RE.match(request.path_params["id"]):
            return Response(status_code=404)
        return await self._write_doc(request, t, request.path_params["id"])

    async def _write_doc(self, request: Request, t: tuple[str, str], doc_id: str) -> Response:
        raw = await request.body()
        if len(raw) > DOC_LIMIT:
            return JSONResponse({"error": "too large"}, status_code=413)
        try:
            data = json.loads(raw or b"{}")
        except ValueError:
            return Response(status_code=400)
        if not isinstance(data, dict):
            return Response(status_code=400)
        data = {k: v for k, v in data.items() if not k.startswith("_") and k != "id"}
        if "remind_at" in data or "reminded" in data:
            # "reminded" belongs to the reminder scanner: it survives only while remind_at stays the same
            prev = self.db.doc(t[0], self._uid(request), t[1], doc_id)
            prev = json.loads(prev["data"]) if prev else {}
            data["reminded"] = bool(prev.get("reminded")) and prev.get("remind_at") == data.get("remind_at")
        self.db.put_doc(t[0], self._uid(request), t[1], doc_id, json.dumps(data, ensure_ascii=False))
        return JSONResponse({"id": doc_id, **data})

    async def delete_doc(self, request: Request) -> Response:
        t = self._doc_target(request)
        if not t:
            return Response(status_code=404)
        ok = self.db.delete_doc(t[0], self._uid(request), t[1], request.path_params["id"])
        return JSONResponse({"ok": ok})

    # --- AI keys & calls -------------------------------------------------------------------
    async def ai_providers(self, request: Request) -> Response:
        return JSONResponse({"providers": ai.PROVIDERS})

    async def ai_keys(self, request: Request) -> Response:
        if not self._app_ok(request, "ai"):
            return Response(status_code=404)
        return JSONResponse({"keys": self.db.secrets_of(self._uid(request))})

    async def ai_add_key(self, request: Request) -> Response:
        if not self._app_ok(request, "ai"):
            return Response(status_code=404)
        b = await _json(request)
        provider, key = b.get("provider"), str(b.get("key") or "").strip()
        name = str(b.get("name") or provider or "").strip()[:40]
        if provider not in ai.PROVIDERS or not (10 <= len(key) <= 400) or not name:
            return JSONResponse({"error": "bad input"}, status_code=400)
        uid = self._uid(request)
        first = not self.db.secrets_of(uid)
        self.db.put_secret(uid, name, provider, str(b.get("model") or "")[:80], crypto.hint(key),
                           crypto.encrypt(self.cfg.master_key, uid, key), bool(b.get("default")) or first)
        return JSONResponse({"ok": True})

    async def ai_models(self, request: Request) -> Response:
        """Models for a key that is being added (checks the key too)."""
        if not self._app_ok(request, "ai"):
            return Response(status_code=404)
        b = await _json(request)
        if b.get("provider") not in ai.PROVIDERS or not (10 <= len(str(b.get("key") or "").strip()) <= 400):
            return JSONResponse({"error": "bad input"}, status_code=400)
        try:
            return JSONResponse({"models": await ai.list_models(b["provider"], str(b["key"]).strip())})
        except ai.AIError as e:
            return JSONResponse({"error": str(e)}, status_code=502)

    async def ai_key_models(self, request: Request) -> Response:
        uid = self._uid(request)
        row = self.db.secret_blob(uid, request.path_params["name"])
        if not row:
            return Response(status_code=404)
        try:
            models = await ai.list_models(row["provider"], crypto.decrypt(self.cfg.master_key, uid, row["ciphertext"]))
        except ai.AIError as e:
            return JSONResponse({"error": str(e)}, status_code=502)
        return JSONResponse({"models": models, "current": row["model"]})

    async def ai_update_key(self, request: Request) -> Response:
        uid, b = self._uid(request), await _json(request)
        if not self.db.secret_blob(uid, request.path_params["name"]):
            return Response(status_code=404)
        self.db.set_secret_model(uid, request.path_params["name"], str(b.get("model") or "")[:80])
        return JSONResponse({"ok": True})

    async def ai_default(self, request: Request) -> Response:
        self.db.set_default_secret(self._uid(request), request.path_params["name"])
        return JSONResponse({"ok": True})

    async def ai_delete(self, request: Request) -> Response:
        self.db.delete_secret(self._uid(request), request.path_params["name"])
        return JSONResponse({"ok": True})

    def _ai_rate_ok(self, uid: int) -> bool:
        now = time.time()
        hits = [t for t in self._ai_hits.get(uid, []) if now - t < 3600]
        if len(hits) >= 120:
            return False
        self._ai_hits[uid] = hits + [now]
        return True

    async def _call_ai(self, uid: int, name: str | None, system: str, messages: list[dict], json_mode: bool = False,
                       max_tokens: int = 1500) -> str:
        row = self.db.secret_blob(uid, name)
        if not row:
            raise ai.AIError("no_key")
        if not self._ai_rate_ok(uid):
            raise ai.AIError("rate_limit")
        key = crypto.decrypt(self.cfg.master_key, uid, row["ciphertext"])
        return await ai.chat(row["provider"], key, row["model"], system, messages, max_tokens, json_mode)

    async def jobs_search(self, request: Request) -> Response:
        """Job search: vacancies from hh.ru (jobs.py), for people with the Jobs app."""
        from . import jobs
        if not self._app_ok(request, "jobs"):
            return Response(status_code=404)
        q = request.query_params
        text = str(q.get("text") or "").strip()
        if not text:
            return JSONResponse({"items": [], "found": 0, "pages": 0, "page": 0})
        try:
            return JSONResponse(await jobs.search_hh(text, str(q.get("area") or "")[:10], q.get("remote") == "1",
                                                     int(q.get("page") or 0), int(q.get("salary") or 0), self.db.kv_get("jobs:hh_token") or ""))
        except jobs.TokenNeeded:
            return JSONResponse({"error": "hh_token_needed"}, status_code=503)
        except (httpx.HTTPError, ValueError) as e:
            return JSONResponse({"error": str(e)[:200]}, status_code=502)

    async def studio_generate(self, request: Request) -> Response:
        """Studio: a picture from a prompt (and a sketch) with the person's own Gemini or OpenAI key."""
        from . import studio
        if not self._app_ok(request, "studio"):
            return Response(status_code=404)
        uid, b = self._uid(request), await _json(request)
        row = None
        for name in ([str(b["key"])] if b.get("key") else []) + [None]:
            r = self.db.secret_blob(uid, name)
            if r and r["provider"] in ("gemini", "openai"):
                row = r
                break
        if row is None:            # the default key is another provider: any Gemini / OpenAI key of this person
            row = self.db._one("SELECT * FROM user_secrets WHERE owner=? AND provider IN ('gemini','openai') ORDER BY is_default DESC LIMIT 1", (uid,))
        if row is None:
            return JSONResponse({"error": "no_image_key"}, status_code=400)
        if not self._ai_rate_ok(uid):
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        sketch = None
        if b.get("sketch"):
            try:
                sketch = base64.b64decode(str(b["sketch"]).split(",")[-1])[:studio.MAX_SKETCH]
            except ValueError:
                return JSONResponse({"error": "bad_sketch"}, status_code=400)
        key = crypto.decrypt(self.cfg.master_key, uid, row["ciphertext"])
        try:
            data, mime = await studio.generate(row["provider"], key, str(b.get("prompt") or ""), sketch, str(b.get("mime") or "image/png"))
        except ai.AIError as e:
            return JSONResponse({"error": str(e)[:300]}, status_code=502)
        self.db.audit(uid, "studio_generate", row["provider"], str(b.get("prompt") or "")[:100])
        return JSONResponse({"image": base64.b64encode(data).decode(), "mime": mime, "provider": row["provider"]})

    async def ai_test(self, request: Request) -> Response:
        try:
            text = await self._call_ai(self._uid(request), request.path_params["name"], "", [{"role": "user", "text": "Say OK."}],
                                       max_tokens=20)
            return JSONResponse({"ok": True, "answer": text[:200]})
        except ai.AIError as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=502)

    async def assistant_chat(self, request: Request) -> Response:
        """The YanOS assistant: an agent that reads and changes the user's own data through tools (assistant.py)."""
        if not self._app_ok(request, "assistant"):
            return Response(status_code=404)
        uid, b = self._uid(request), await _json(request)
        raw = [m for m in (b.get("messages") or [])[-20:] if isinstance(m, dict) and m.get("text")]
        history = [{"role": "assistant" if m.get("role") == "assistant" else "user", "text": str(m.get("text", ""))[:8000]} for m in raw]
        if not history or history[-1]["role"] != "user":
            return Response(status_code=400)
        last = raw[-1]                                             # a photo goes with the last question only (not kept)
        if isinstance(last.get("image"), str) and len(last["image"]) < 1_800_000 and last.get("mime") in ("image/jpeg", "image/png", "image/webp"):
            history[-1].update(image=last["image"], mime=last["mime"])
        try:
            now = dt.datetime.fromisoformat(str(b.get("now", ""))[:16])
        except ValueError:
            now = dt.datetime.now()
        tools = assistant.Tools(self.db, uid, lambda app: self._app_ok(request, app), now.date(), self.mail)
        available = [n for n, (app, _) in assistant.TOOLS.items() if self._app_ok(request, app)]
        u = request.state.user
        system = assistant.system_prompt(i18n.user_lang(u), now, available, u.get("nickname") or u["first_name"])
        usage = ai.track()
        try:
            out = await assistant.converse(lambda s, m: self._call_ai(uid, None, s, m, json_mode=True, max_tokens=2000), tools, system, history)
        except ai.AIError as e:
            return JSONResponse({"error": str(e), "usage": usage}, status_code=502)
        size = len(system) + sum(len(m["text"]) for m in history) + len(out["reply"])
        usage["ctx"] = size // 4                                   # the length of the chat, steady from answer to answer
        if not usage["calls"] or not usage["spent"]:              # a provider that does not report usage: estimate (≈4 characters a token)
            usage.update({"spent": size // 4, "est": True})
        return JSONResponse({**out, "usage": usage})

    async def ai_chat(self, request: Request) -> Response:
        b = await _json(request)
        msgs = [{"role": "assistant" if m.get("role") == "assistant" else "user", "text": str(m.get("text", ""))[:20000],
                 **({"image": m["image"], "mime": m.get("mime", "image/jpeg")} if m.get("image") else {})}
                for m in (b.get("messages") or [])[-30:] if isinstance(m, dict)]
        if not msgs:
            return Response(status_code=400)
        try:
            text = await self._call_ai(self._uid(request), b.get("key"), str(b.get("system", ""))[:4000], msgs,
                                       bool(b.get("json")))
            return JSONResponse({"text": text})
        except ai.AIError as e:
            return JSONResponse({"error": str(e)}, status_code=502)

    async def calories_estimate(self, request: Request) -> Response:
        if not self._app_ok(request, "calories"):
            return Response(status_code=404)
        b = await _json(request)
        text, image = str(b.get("text", ""))[:2000], b.get("image")
        if not text and not image:
            return Response(status_code=400)
        lang = i18n.user_lang(request.state.user)
        msg = {"role": "user", "text": text or "Estimate this meal."}
        if image:
            if len(image) > 6_000_000:
                return JSONResponse({"error": "image too large"}, status_code=413)
            msg.update(image=image, mime=b.get("mime", "image/jpeg"))
        try:
            raw = await self._call_ai(self._uid(request), b.get("key"), ai.CALORIES_SYSTEM.replace("{lang}", i18n.NAMES[lang]),
                                      [msg], json_mode=True)
            data = ai.parse_json(raw)
        except ai.AIError as e:
            return JSONResponse({"error": str(e)}, status_code=502)
        items = []
        for it in (data.get("items") or [])[:20]:
            try:
                items.append({"name": str(it.get("name", ""))[:80], **{k: round(float(it.get(k) or 0), 1)
                                                                      for k in ("grams", "kcal", "protein", "fat", "carbs", "fiber", "sugar")}})
            except (TypeError, ValueError):
                continue
        return JSONResponse({"items": items, "note": str(data.get("note", ""))[:300]})

    async def gallery_describe(self, request: Request) -> Response:
        """Album title, cover and captions from ONE contact sheet of up to 20 numbered previews (made in the browser)."""
        if not self._app_ok(request, "gallery"):
            return Response(status_code=404)
        b = await _json(request)
        image, mode = b.get("image"), b.get("mode") if b.get("mode") in ai.GALLERY_SHAPES else "album"
        try:
            n, start = max(1, min(int(b.get("n") or 1), 20)), max(0, min(int(b.get("start") or 0), 1000))
        except (TypeError, ValueError):
            return Response(status_code=400)
        if not isinstance(image, str) or not image or len(image) > 3_000_000:
            return JSONResponse({"error": "image"}, status_code=413 if image else 400)
        lang = i18n.user_lang(request.state.user)
        system = ai.GALLERY_SYSTEM.format(n=n, album=str(b.get("album") or "")[:60].replace('"', "'"), lang=i18n.NAMES[lang],
                                          shape=ai.GALLERY_SHAPES[mode].format())
        hint = f"The photos are numbered {start + 1}..{start + n}." if start else ""
        try:
            raw = await self._call_ai(self._uid(request), None, system, [{"role": "user", "text": hint or "Describe the album.", "image": image, "mime": "image/jpeg"}],
                                      json_mode=True, max_tokens=300 + 40 * n)
            data = ai.parse_json(raw)
        except ai.AIError as e:
            return JSONResponse({"error": str(e)}, status_code=502)
        caps = {}
        for k, v in (data.get("captions") or {}).items() if isinstance(data.get("captions"), dict) else []:
            try:
                num = int(k)
            except (TypeError, ValueError):
                continue
            if start < num <= start + n and str(v or "").strip():
                caps[str(num)] = str(v).strip()[:120]
        try:
            cover = int(data.get("cover") or 0)
        except (TypeError, ValueError):
            cover = 0
        return JSONResponse({"title": str(data.get("title") or "")[:60], "subtitle": str(data.get("subtitle") or "")[:120],
                             "cover": cover if start < cover <= start + n else 0, "captions": caps})

    # --- files (stored in the user's own chat with the bot) ------------------------------------
    def _kind(self, request: Request) -> str | None:
        kind = request.query_params.get("kind", "drive")
        if kind == "drive" and not self._app_ok(request, "drive") and any(self._app_ok(request, a) for a in ("site", "mail", "video", "gallery")):
            return kind   # the site studio keeps its images and Mail its attachments on Drive even without the Drive app
        if kind == "books" and request.method == "GET" and self._app_ok(request, "books"):
            return kind   # books show up on Drive as a system folder (uploads go through the Books app)
        return kind if kind in ("drive", "music") and self._app_ok(request, kind) else None

    async def list_files(self, request: Request) -> Response:
        kind = self._kind(request)
        if not kind:
            return Response(status_code=404)
        uid = self._uid(request)
        return JSONResponse({"items": [{**_file_view(f)} for f in self.db.files(uid, kind)],
                             "usage": self.db.files_usage(uid)})

    async def upload(self, request: Request) -> Response:
        kind = self._kind(request)
        if not kind or not self.bot.enabled:
            return Response(status_code=404)
        name = re.sub(r"[\x00-\x1f/\\]", "_", request.query_params.get("name", "file"))[:120] or "file"
        size = int(request.headers.get("content-length") or 0)
        if size > FILE_LIMIT:
            return JSONResponse({"error": "too_large"}, status_code=413)
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > FILE_LIMIT:
                return JSONResponse({"error": "too_large"}, status_code=413)
        uid = self._uid(request)
        mime = request.headers.get("content-type", "application/octet-stream")[:100]
        try:
            msg = await self.bot.upload(uid, kind, name, bytes(body), mime)
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        row = _file_row_from_message(msg, uid, kind, name, mime, request.query_params.get("folder", "").strip("/")[:200],
                                     stored=bool(self.bot.storage_chat))
        if not row:
            return JSONResponse({"error": "telegram"}, status_code=502)
        self.db.add_file(row)
        return JSONResponse(_file_view(row))

    async def browser_ticket(self, request: Request) -> Response:
        """The owner's browser (browser.py) opens on its own address with a 2-minute ticket; nobody else's."""
        if not request.state.owner or not getattr(self, "browser", None):
            return Response(status_code=404)
        return JSONResponse({"url": self.browser.ticket(self._uid(request), i18n.user_lang(request.state.user))})

    async def browser_save(self, request: Request) -> Response:
        """The Android client's browser: the Pi fetches a link itself (with the page's cookies) straight into Drive."""
        if not request.state.owner or not getattr(self, "browser", None):
            return Response(status_code=404)
        b = await _json(request)
        url = str(b.get("url") or "")
        if not re.match(r"^https?://", url):
            return JSONResponse({"error": "bad_url"}, status_code=400)
        job = self.browser.start(url, str(b.get("name") or ""), str(b.get("folder") or "Downloads"), str(b.get("cookie") or "")[:16000],
                                 str(b.get("referer") or "")[:2000], str(request.headers.get("user-agent") or "")[:400])
        return JSONResponse({"job": job})

    async def browser_jobs(self, request: Request) -> Response:
        if not request.state.owner or not getattr(self, "browser", None):
            return Response(status_code=404)
        return JSONResponse({"jobs": sorted(self.browser.jobs.values(), key=lambda j: -j["at"])[:30]})

    async def set_cover(self, request: Request) -> Response:
        """A cover chosen by the owner of a track (or any file): a small picture kept on the Pi, served by /cover."""
        f = self.db.file(request.path_params["id"])
        if not f or f["owner"] != self._uid(request):
            return Response(status_code=404)
        body = await request.body()
        if len(body) > 600 * 1024 or not (body[:3] == b"\xff\xd8\xff" or body[:8] == b"\x89PNG\r\n\x1a\n" or body[8:12] == b"WEBP"):
            return JSONResponse({"error": "bad_image"}, status_code=400)
        d = self.cfg.data_dir / "covers"
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{f['id']}.img").write_bytes(body)
        self.cache.drop(f"thumb-{f['id']}")
        return JSONResponse({"ok": True})

    async def upload_mode(self, request: Request) -> Response:
        """Drive+: the bot asks where to put files, then takes everything you send it for 5 minutes."""
        if not self._app_ok(request, "storage") or not self.bot.enabled:
            return JSONResponse({"error": "need_plus"}, status_code=403)
        await self.bot.upload_mode.start(request.state.user)
        return JSONResponse({"ok": True, "bot": self.cfg.bot_username})

    # --- Storage+: big files as parts ------------------------------------------------------
    async def big_start(self, request: Request) -> Response:
        uid, b = self._uid(request), await _json(request)
        if not self._app_ok(request, "storage") or not self.bot.enabled:
            return JSONResponse({"error": "need_plus"}, status_code=403)
        kind = b.get("kind") if b.get("kind") in ("drive", "music", "books") else "drive"
        if not self._app_ok(request, kind):
            return Response(status_code=404)
        size = int(b.get("size") or 0)
        if not 0 < size <= PLUS_LIMIT:
            return JSONResponse({"error": "too_large"}, status_code=413)
        now = time.time()
        for k in [k for k, v in self._big.items() if now - v["at"] > 6 * 3600]:
            self._big.pop(k, None)
        bid = secrets.token_urlsafe(12)
        n = -(-size // PART)
        self._big[bid] = {"uid": uid, "kind": kind, "name": re.sub(r"[\x00-\x1f/\\]", "_", str(b.get("name") or "file"))[:120] or "file",
                          "mime": str(b.get("mime") or "application/octet-stream")[:100], "folder": str(b.get("folder") or "").strip("/")[:200],
                          "size": size, "parts": [None] * n, "at": now}
        return JSONResponse({"id": bid, "part": PART, "parts": n})

    async def big_part(self, request: Request) -> Response:
        up = self._big.get(request.path_params["id"])
        n = request.path_params["n"]
        if not up or up["uid"] != self._uid(request) or not 0 <= n < len(up["parts"]):
            return Response(status_code=404)
        want = PART if n < len(up["parts"]) - 1 else up["size"] - PART * (len(up["parts"]) - 1)
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > want:
                return JSONResponse({"error": "bad_part"}, status_code=400)
        if len(body) != want:
            return JSONResponse({"error": "bad_part"}, status_code=400)
        try:
            msg = await self.bot.upload(up["uid"], "drive", f"{up['name']}.{n + 1:03d}.part", bytes(body), "application/octet-stream")
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        doc = msg.get("document") or {}
        if not doc.get("file_id"):
            return JSONResponse({"error": "telegram"}, status_code=502)
        up["parts"][n], up["at"] = doc["file_id"], time.time()
        return JSONResponse({"ok": True})

    async def big_done(self, request: Request) -> Response:
        bid = request.path_params["id"]
        up = self._big.get(bid)
        if not up or up["uid"] != self._uid(request) or None in up["parts"]:
            return JSONResponse({"error": "incomplete"}, status_code=400)
        self._big.pop(bid, None)
        row = {"id": secrets.token_urlsafe(9), "owner": up["uid"], "kind": up["kind"], "name": up["name"], "size": up["size"], "mime": up["mime"],
               "folder": up["folder"], "tg_file_id": up["parts"][0],
               "meta": json.dumps({"parts": up["parts"], **({"s": 1} if self.bot.storage_chat else {})})}
        self.db.add_file(row)
        self.db.audit(up["uid"], "big_file", up["name"][:80], str(up["size"]))
        return JSONResponse(_file_view(row))

    async def file_warm(self, request: Request) -> Response:
        """Get a file into the local copy ahead of time (the next clips in the feed), without waiting for it."""
        import asyncio
        f = self.db.file(request.path_params["id"])
        if not f or f["owner"] != self._uid(request):
            return Response(status_code=404)
        parts = json.loads(f.get("meta") or "{}").get("parts")
        if parts and not self._app_ok(request, "storage"):
            return JSONResponse({"error": "need_plus"}, status_code=402)
        if self.cache.cached(f["id"]) or parts:           # Drive+ files stream from Telegram: nothing to copy ahead
            return JSONResponse({"ok": True, "ready": True})

        async def go():
            try:
                if parts:
                    async def urls():
                        return [await self.bot.file_url(p) for p in parts]
                    await self.cache.get_parts(f["id"], urls)
                else:
                    await self.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))
            except Exception:  # noqa: BLE001
                pass
        task = asyncio.get_running_loop().create_task(go())
        self._warming = getattr(self, "_warming", set())
        self._warming.add(task)
        task.add_done_callback(self._warming.discard)
        return JSONResponse({"ok": True, "ready": False})

    def _may_open(self, f: dict | None, uid: int) -> bool:
        """My own file, or a photo in a shared album we are both in."""
        return bool(f) and (f["owner"] == uid or self.albums.can_see(uid, f["id"]))

    async def file_content(self, request: Request) -> Response:
        f = self.db.file(request.path_params["id"])
        if not self._may_open(f, self._uid(request)):
            return Response(status_code=404)
        if request.state.user.get("_audit_by"):
            self.db.audit(request.state.user["_audit_by"], "support_mode_file", str(f["owner"]), f["name"][:100])
        # Small files: served from a local copy (starts fast, seeks, survives Telegram hiccups), made on first use.
        # Drive+ files (parts, up to gigabytes: films, series): streamed straight from Telegram, only the bytes asked for.
        meta = json.loads(f.get("meta") or "{}")
        parts = meta.get("parts")
        if (parts or meta.get("tg_only")) and f["owner"] == self._uid(request) and not self._app_ok(request, "storage"):
            return JSONResponse({"error": "need_plus"}, status_code=402)    # Drive+ ended: the file is kept, it opens again after renewing
        if meta.get("tg_only"):
            return JSONResponse({"error": "tg_only"}, status_code=409)      # over 20 MB from the bot: only Telegram can send it back
        safe = str(f["mime"] or "").split(";")[0].strip().lower()
        inline_ok = safe.startswith(("image/", "audio/", "video/")) and safe != "image/svg+xml" or safe in ("application/pdf", "text/plain")
        guard = {"x-content-type-options": "nosniff"} if safe == "application/pdf" else \
            {"content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'", "x-content-type-options": "nosniff"}
        if parts and not self.cache.cached(f["id"]):     # an older joined copy is still used while it is there
            hdrs = {"cache-control": "private, max-age=3600", **guard}
            if request.query_params.get("download") or not inline_ok:
                hdrs["content-disposition"] = f"attachment; filename*=UTF-8''{_quote(f['name'])}"
            return await self.tgstream.response(request, f, hdrs)
        try:
            path = self.cache.cached(f["id"]) if parts else await self.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))
        except Exception:  # noqa: BLE001 — fall back to streaming straight from Telegram
            path = None
        if path:
            hdrs = {"cache-control": "private, max-age=86400", **guard}
            if request.query_params.get("download") or not inline_ok:     # anything else (HTML, SVG...) only as a download
                hdrs["content-disposition"] = f"attachment; filename*=UTF-8''{_quote(f['name'])}"
            return FileResponse(path, media_type=f["mime"] or "application/octet-stream", headers=hdrs)
        try:
            url = await self.bot.file_url(f["tg_file_id"])
        except Exception:  # noqa: BLE001
            return Response("Telegram file unavailable", status_code=502)
        headers = {"range": request.headers["range"]} if "range" in request.headers else {}
        client = httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10))
        upstream = await client.send(client.build_request("GET", url, headers=headers), stream=True)
        out = {k: v for k, v in upstream.headers.items() if k.lower() in ("content-length", "content-range", "accept-ranges")}
        out["content-type"] = f["mime"] or "application/octet-stream"
        out["cache-control"] = "private, max-age=3600"
        out.update(guard)
        if request.query_params.get("download") or not inline_ok:
            out["content-disposition"] = f"attachment; filename*=UTF-8''{_quote(f['name'])}"

        async def body():
            try:
                async for chunk in upstream.aiter_raw():
                    yield chunk
            finally:
                await upstream.aclose()
                await client.aclose()
        return StreamingResponse(body(), status_code=upstream.status_code, headers=out)

    async def file_thumb(self, request: Request) -> Response:
        """A small preview of a picture for grids (Gallery, Drive, chats): a few KB instead of the whole photo."""
        f = self.db.file(request.path_params["id"])
        if not self._may_open(f, self._uid(request)):
            return Response(status_code=404)
        meta = json.loads(f.get("meta") or "{}")
        if meta.get("thumb"):
            return await self.file_cover(request)
        if not str(f["mime"] or "").startswith("image/") or meta.get("parts") or meta.get("tg_only") or f["size"] > 20 * 1024 * 1024:
            return Response(status_code=404)
        try:
            src = await self.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))
        except Exception:  # noqa: BLE001
            return Response(status_code=502)
        path = await self.cache.thumb(f["id"], src)
        if not path:
            return Response(status_code=404)
        return FileResponse(path, media_type="image/jpeg", headers={"cache-control": "private, max-age=2592000"})

    async def file_cover(self, request: Request) -> Response:
        f = self.db.file(request.path_params["id"])
        if not self._may_open(f, self._uid(request)):
            return Response(status_code=404)
        own = self.cfg.data_dir / "covers" / f"{f['id']}.img"
        if own.is_file():
            data = own.read_bytes()
            mt = "image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg"
            return Response(data, media_type=mt, headers={"cache-control": "private, max-age=300"})
        thumb = json.loads(f.get("meta") or "{}").get("thumb")
        if not thumb:
            return Response(status_code=404)
        try:                                          # kept on the Pi too: a Gallery grid asks for many of them at once
            path = await self.cache.get(f"thumb-{f['id']}", lambda: self.bot.file_url(thumb))
        except Exception:  # noqa: BLE001
            return Response(status_code=502)
        return FileResponse(path, media_type="image/jpeg", headers={"cache-control": "private, max-age=604800"})

    async def update_file(self, request: Request) -> Response:
        b = await _json(request)
        fields = {k: str(b[k])[:200].strip("/") if k == "folder" else str(b[k])[:120] for k in ("name", "folder") if k in b}
        if b.get("kind") in ("drive", "music") and self._app_ok(request, b["kind"]):
            f = self.db.file(request.path_params["id"])
            if f and (b["kind"] == "drive" or (f["mime"] or "").startswith("audio/") or f["name"].lower().endswith(
                    (".mp3", ".m4a", ".ogg", ".opus", ".flac", ".wav", ".aac"))):
                fields["kind"] = b["kind"]
        if "meta" in b and isinstance(b["meta"], dict):
            f = self.db.file(request.path_params["id"])
            if f and f["owner"] == self._uid(request):
                meta = json.loads(f.get("meta") or "{}")
                for k in ("title", "performer", "album", "comment", "year", "genre"):
                    if k in b["meta"]:
                        meta[k] = str(b["meta"][k] or "")[:200]
                if isinstance(b["meta"].get("tags"), list):
                    meta["tags"] = [str(t)[:40] for t in b["meta"]["tags"]][:12]
                fields["meta"] = json.dumps(meta, ensure_ascii=False)[:8000]
        self.db.update_file(request.path_params["id"], self._uid(request), **fields)
        return JSONResponse({"ok": True})

    async def rename_folder(self, request: Request) -> Response:
        if not any(self._app_ok(request, a) for a in ("drive", "gallery", "video")):     # Gallery: an album is a folder in Photos; Video: its folders
            return Response(status_code=404)
        b = await _json(request)
        old, new = str(b.get("old", "")).strip("/"), str(b.get("new", "")).strip("/")[:200]
        if not old or new == old or new.startswith(old + "/"):
            return Response(status_code=400)
        self.db.rename_folder(self._uid(request), old, new)
        return JSONResponse({"ok": True})

    async def keep_file(self, request: Request) -> Response:
        """File an upload from the Inbox (what was sent to the bot) into a folder and tidy it out of the bot chat."""
        uid, f = self._uid(request), self.db.file(request.path_params["id"])
        if not f or f["owner"] != uid:
            return Response(status_code=404)
        b = await _json(request)
        meta = json.loads(f.get("meta") or "{}")
        chat = meta.pop("chat", [])
        meta.pop("inbox", None)
        fields = {"meta": json.dumps(meta, ensure_ascii=False)}
        if "folder" in b:
            fields["folder"] = str(b["folder"] or "")[:200].strip("/")
        self.db.update_file(f["id"], uid, **fields)
        if b.get("clean", True):
            await self.bot.clean_chat(uid, chat)
        return JSONResponse({"ok": True})

    async def delete_file(self, request: Request) -> Response:
        f = self.db.file(request.path_params["id"])
        if f and f["owner"] == self._uid(request):
            await self.bot.clean_chat(f["owner"], json.loads(f.get("meta") or "{}").get("chat", []))
            self.db.delete_file(f["id"], self._uid(request))
            self.albums.file_gone(f["id"])
            self.cache.drop(f["id"])
            self.cache.drop(f"thumb-{f['id']}")
        return JSONResponse({"ok": True})

    async def send_file(self, request: Request) -> Response:
        f = self.db.file(request.path_params["id"])
        if not f or f["owner"] != self._uid(request):
            return Response(status_code=404)
        meta = json.loads(f.get("meta") or "{}")
        if meta.get("parts"):
            return JSONResponse({"ok": False, "error": "too_big"})     # a bot can not send a file over 50 MB into Telegram
        if meta.get("tg_only") and not self._app_ok(request, "storage"):
            return JSONResponse({"ok": False, "error": "need_plus"})
        ok = await self.bot.send_stored(f["owner"], f["kind"], f["tg_file_id"], f["name"])
        return JSONResponse({"ok": ok})

    # --- personal site ------------------------------------------------------------------
    def _taken_subdomains(self) -> set[str]:
        return {p.subdomain for p in self.registry.all() if p.subdomain} | {self.cfg.admin_host.split(".")[0], self.cfg.launcher.split(".")[0]}

    async def site(self, request: Request) -> Response:
        if not self._app_ok(request, "site"):
            return Response(status_code=404)
        uid = self._uid(request)
        s = self.db.site_by_owner(uid)
        if not s:
            return JSONResponse({"site": None, "schema": sites.BLOCKS, "owner_blocks": sorted(sites.OWNER_ONLY_BLOCKS)})
        posts = [{"id": p["id"], "slug": p["slug"], "status": p["status"], **json.loads(p["data"])}
                 for p in self.db.posts(s["slug"])]
        return JSONResponse({"site": {"slug": s["slug"], "status": s["status"], "published_at": s["published_at"],
                                      "url": f"https://{s['slug']}.{self.cfg.domain}/",
                                      "dirty": s["draft"] != s["published"]},
                             "draft": json.loads(s["draft"]), "posts": posts, "schema": sites.BLOCKS,
                             "owner_blocks": sorted(sites.OWNER_ONLY_BLOCKS) if request.state.owner else []})

    async def site_request(self, request: Request) -> Response:
        if not self._app_ok(request, "site"):
            return Response(status_code=404)
        uid = self._uid(request)
        u = self.db.get_user(uid)
        if self.db.site_by_owner(uid):
            return JSONResponse({"error": "exists"}, status_code=409)
        if not u.get("real_first") or not u.get("real_last"):
            return JSONResponse({"error": "name_required"}, status_code=400)
        slug = sites.make_slug(u["real_first"], u["real_last"])
        base, n = slug, 2
        while self.db.site(slug) or not sites.slug_ok(slug, self._taken_subdomains()):
            if not sites.SLUG_RE.match(base):
                return JSONResponse({"error": "bad_slug"}, status_code=400)
            slug, n = f"{base}-{n}", n + 1
        owner = request.state.owner
        draft = sites.default_draft(f"{u['real_first']} {u['real_last']}", i18n.user_lang(u), owner, self.cfg.bot_username)
        self.db.create_site(slug, uid, json.dumps(draft, ensure_ascii=False), "approved" if owner else "pending")
        self.db.audit(uid, "site_request", slug)
        if not owner:
            await self.bot.site_request_to_owner(u, slug)
        return await self.site(request)

    async def site_save(self, request: Request) -> Response:
        uid = self._uid(request)
        if not self.db.site_by_owner(uid) or not self._app_ok(request, "site"):
            return Response(status_code=404)
        raw = await request.body()
        if len(raw) > 512 * 1024:
            return JSONResponse({"error": "too large"}, status_code=413)
        draft = sites.clean_draft(json.loads(raw or b"{}"), request.state.owner)
        self.db.save_site_draft(uid, json.dumps(draft, ensure_ascii=False))
        return JSONResponse({"ok": True, "draft": draft})

    async def site_publish(self, request: Request) -> Response:
        uid = self._uid(request)
        s = self.db.site_by_owner(uid)
        if not s or not self._app_ok(request, "site"):
            return Response(status_code=404)
        self.db.publish_site(uid)
        self.db.audit(uid, "site_publish", s["slug"])
        return JSONResponse({"ok": True, "live": s["status"] == "approved"})

    async def site_post_save(self, request: Request) -> Response:
        uid = self._uid(request)
        s = self.db.site_by_owner(uid)
        if not s:
            return Response(status_code=404)
        b = await _json(request)
        post_id = b.get("id") if ID_RE.match(str(b.get("id") or "")) else secrets.token_urlsafe(8)
        title = b.get("title") or {}
        first_title = next((v for v in title.values() if v), "post")
        slug = sites.translit(str(b.get("slug") or first_title))[:60] or post_id.lower()
        data = {"title": {lg: str(title.get(lg, ""))[:200] for lg in i18n.LANGS},
                "body": {lg: str((b.get("body") or {}).get(lg, ""))[:50000] for lg in i18n.LANGS},
                "cover": c if sites.MEDIA_RE.match(c := str(b.get("cover") or "")[:40]) else sites.safe_url(str(b.get("cover") or ""))}
        existing = self.db.post_by_slug(s["slug"], slug)
        if existing and existing["id"] != post_id:
            slug = f"{slug}-{post_id[:4].lower()}"
        self.db.put_post(s["slug"], post_id, slug, json.dumps(data, ensure_ascii=False),
                         "published" if b.get("status") == "published" else "draft")
        return JSONResponse({"id": post_id, "slug": slug})

    async def site_post_delete(self, request: Request) -> Response:
        s = self.db.site_by_owner(self._uid(request))
        if s:
            self.db.delete_post(s["slug"], request.path_params["id"])
        return JSONResponse({"ok": True})

    async def site_stats(self, request: Request) -> Response:
        s = self.db.site_by_owner(self._uid(request))
        if not s:
            return Response(status_code=404)
        days = int(request.query_params.get("days", "30") or 30)
        since = time.strftime("%Y-%m-%d", time.gmtime(time.time() - days * 86400))
        return JSONResponse(self.db.stats(s["slug"], since))

    async def support(self, request: Request) -> Response:
        """A support request goes to the owner in the bot; the owner's reply comes back to the user in the bot."""
        uid = self._uid(request)
        text = str((await _json(request)).get("text", "")).strip()[:3000]
        if not text:
            return Response(status_code=400)
        now = time.time()
        hits = [t for t in self._support_hits.get(uid, []) if now - t < 3600]
        if len(hits) >= 5:
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        self._support_hits[uid] = hits + [now]
        if not await self.bot.support_to_owner(request.state.user, text):
            return JSONResponse({"error": "bot"}, status_code=502)
        self.db.audit(uid, "support_request", "", text[:100])
        return JSONResponse({"ok": True})

    # --- notifications on the device (Web Push) ------------------------------------------------
    async def service_worker(self, request: Request) -> Response:
        return FileResponse(WEB / "sw.js", media_type="text/javascript", headers={"cache-control": "no-cache", "service-worker-allowed": "/"})

    async def push_info(self, request: Request) -> Response:
        from .push import public_key
        uid = self._uid(request)
        return JSONResponse({"key": public_key(self.cfg.master_key), "mode": self.push.mode(uid), "devices": len(self.push.subs(uid))})

    async def push_mode(self, request: Request) -> Response:
        from .push import MODES
        mode = (await _json(request)).get("mode")
        if mode not in MODES:
            return Response(status_code=400)
        self.db.kv_set(f"notify:{self._uid(request)}", mode)
        return JSONResponse({"ok": True})

    async def push_subscribe(self, request: Request) -> Response:
        from .push import endpoint_ok
        b = await _json(request)
        endpoint, keys = str(b.get("endpoint", ""))[:1000], b.get("keys") or {}
        if not endpoint_ok(endpoint) or not keys.get("p256dh") or not keys.get("auth"):
            return JSONResponse({"error": "bad_subscription"}, status_code=400)
        self.db._q("INSERT INTO push_subs VALUES (?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET tg_id=excluded.tg_id, p256dh=excluded.p256dh, auth=excluded.auth",
                   (endpoint, self._uid(request), str(keys["p256dh"])[:200], str(keys["auth"])[:100], int(time.time())))
        return JSONResponse({"ok": True})

    async def push_unsubscribe(self, request: Request) -> Response:
        self.db._q("DELETE FROM push_subs WHERE endpoint=? AND tg_id=?", (str((await _json(request)).get("endpoint", "")), self._uid(request)))
        return JSONResponse({"ok": True})

    async def push_test(self, request: Request) -> Response:
        u = request.state.user
        n = await self.push.send(self._uid(request), "YanOS", i18n.t("push.test", i18n.user_lang(u)), "/#/settings")
        return JSONResponse({"ok": n > 0, "sent": n})

    async def install_page(self, request: Request) -> Response:
        """Public: how to use YanOS in Telegram, in a browser, on Android and iPhone."""
        from . import install_page
        return HTMLResponse(install_page.page(install_page.pick_lang(request), self.cfg.launcher, self.cfg.bot_username),
                            headers={"cache-control": "public, max-age=600"})

    async def manifest(self, request: Request) -> Response:
        """Web app manifest: "Add to Home Screen" opens YanOS full screen, as an app (Android, iPhone, computers)."""
        return JSONResponse({"name": "YanOS", "short_name": "YanOS", "id": "/", "start_url": "/", "scope": "/", "display": "standalone",
                             "background_color": "#f4f4f6", "theme_color": "#f4f4f6", "lang": "en",
                             "icons": [{"src": "/_yanos/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                                       {"src": "/_yanos/icon-180.png", "sizes": "180x180", "type": "image/png"},
                                       {"src": "/_yanos/logo.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any"}]},
                            media_type="application/manifest+json", headers={"cache-control": "public, max-age=3600"})

    async def build(self, request: Request) -> Response:
        """The build the server runs now: the app compares it with its own and offers to reload after a release."""
        return JSONResponse({"build": VERSION, "release": RELEASE}, headers={"cache-control": "no-store"})

    async def rates(self, request: Request) -> Response:
        """Exchange rates of the European Central Bank (one euro in each currency), asked at most twice a day."""
        got = json.loads(self.db.kv_get("ecb_rates") or "{}")
        if time.time() - got.get("at", 0) > 12 * 3600:
            try:
                async with httpx.AsyncClient(timeout=10) as client:
                    r = await client.get("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml")
                rates = {m.group(1): float(m.group(2)) for m in re.finditer(r"currency='([A-Z]{3})' rate='([0-9.]+)'", r.text)}
                day = (re.search(r"time='([0-9-]{10})'", r.text) or [None, ""])[1]
                if rates:
                    got = {"at": int(time.time()), "date": day, "rates": {"EUR": 1.0, **rates}}
                    self.db.kv_set("ecb_rates", json.dumps(got))
            except (httpx.HTTPError, ValueError):
                pass
        return JSONResponse({"base": "EUR", "date": got.get("date", ""), "rates": got.get("rates") or {"EUR": 1.0}},
                            headers={"cache-control": "private, max-age=3600"})

    async def calendar_feed(self, request: Request) -> Response:
        """Secret subscription link for Google / Apple / Outlook calendars; rotate=true issues a new one."""
        if not self._app_ok(request, "calendar"):
            return Response(status_code=404)
        uid = self._uid(request)
        token = self.db.kv_get(f"calfeed:{uid}")
        if not token or (await _json(request)).get("rotate"):
            if token:
                self.db.kv_set(f"caltoken:{token}", "")
            token = secrets.token_urlsafe(24)
            self.db.kv_set(f"calfeed:{uid}", token)
            self.db.kv_set(f"caltoken:{token}", str(uid))
        url = f"https://{self.host}/cal/{token}.ics"
        return JSONResponse({"url": url, "webcal": url.replace("https://", "webcal://", 1)})

    async def calendar_ics(self, request: Request) -> Response:
        uid = self.db.kv_get(f"caltoken:{request.path_params['token']}")
        user = self.db.get_user(int(uid)) if uid else None
        if not user or (user["status"] != "approved" and user["tg_id"] != self.cfg.owner_id):
            return Response(status_code=404)
        rows = self.db.docs("calendar", user["tg_id"], "events", limit=5000)
        body = calfeed.build(rows, f"YanOS · {user.get('nickname') or user['first_name']}")
        return Response(body, media_type="text/calendar; charset=utf-8", headers={"cache-control": "no-cache"})

    async def terms(self, request: Request) -> Response:
        """Public Terms of Use, Privacy and Copyright (English only, no login) — linked from the bot and the settings."""
        page = (WEB / "terms.html").read_text(encoding="utf-8").replace("__V__", VERSION)
        return HTMLResponse(page, headers={"cache-control": "no-cache"})

    async def site_preview(self, request: Request) -> Response:
        s = self.db.site_by_owner(self._uid(request))
        if not s:
            return Response(status_code=404)
        draft = json.loads(s["draft"])
        lang = request.query_params.get("lang") if request.query_params.get("lang") in draft["langs"] else draft["default_lang"]
        posts = [sites.post_view(p, lang, draft["default_lang"]) for p in self.db.posts(s["slug"], published_only=True)]
        page = sites.render_home(draft, lang, f"https://{s['slug']}.{self.cfg.domain}", posts, self.cfg.bot_username, self._preview_media)
        return Response(page, media_type="text/html; charset=utf-8", headers={"cache-control": "no-store"})

    @staticmethod
    def _preview_media(mid: str) -> str:
        return f"/api/files/{mid}/content"   # the owner's own copy, readable with their session

    async def site_render(self, request: Request) -> Response:
        """Live preview of an unsaved draft (the studio's iframe)."""
        s = self.db.site_by_owner(self._uid(request))
        if not s or not self._app_ok(request, "site"):
            return Response(status_code=404)
        b = await _json(request)
        draft = sites.clean_draft(b.get("draft") or {}, request.state.owner)
        lang = b.get("lang") if b.get("lang") in draft["langs"] else draft["default_lang"]
        posts = [sites.post_view(p, lang, draft["default_lang"]) for p in self.db.posts(s["slug"], published_only=True)]
        page = sites.render_home(draft, lang, f"https://{s['slug']}.{self.cfg.domain}", posts, self.cfg.bot_username, self._preview_media)
        return Response(page, media_type="text/html; charset=utf-8", headers={"cache-control": "no-store"})

    async def site_media(self, request: Request) -> Response:
        """Make a Drive image usable on the public site (only images; only the owner's own files)."""
        uid, b = self._uid(request), await _json(request)
        f = self.db.file(str(b.get("file_id", "")))
        if not f or f["owner"] != uid or not self.db.site_by_owner(uid):
            return Response(status_code=404)
        if not ((f["mime"] or "").startswith("image/") or re.search(r"\.(jpe?g|png|gif|webp)$", f["name"], re.I)):
            return JSONResponse({"error": "not_image"}, status_code=400)
        self.db.update_file(f["id"], uid, public=1)
        return JSONResponse({"value": f"media:{f['id']}"})


VERSION = str(int(time.time()))  # changes with every restart, i.e. every release
_rel = re.search(r"releases[\\/]r(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})", str(Path(__file__).resolve()))
RELEASE = f"{_rel[1]}.{_rel[2]}.{_rel[3]} {_rel[4]}:{_rel[5]}" if _rel else ""      # the release the Pi runs (from its folder name)


async def launcher_index(request: Request) -> Response:
    page = (WEB / "launcher" / "index.html").read_text(encoding="utf-8").replace("__V__", VERSION) \
        .replace("__WORDMARK__", wordmark.splash_paths()).replace("__STARS__", wordmark.stars_svg())
    return HTMLResponse(page, headers={"cache-control": "no-store"})


async def _json(request: Request) -> dict:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


def _quote(name: str) -> str:
    from urllib.parse import quote
    return quote(name, safe="")
