"""ASGI entry: routes every request by Host.

  /_yanos/*                     -> core internals on any host (health, shared UI kit, translations, login)
  <admin_host>                  -> admin (owner only)
  os.<domain> (launcher_host)   -> launcher with built-in modules (approved users)
  <subdomain>.<domain>          -> project (proxied process or static files), only for users with access
  <first>-<last>.<domain>       -> personal public site (approved + published)
  yanos.<domain>, forms.<domain> -> the public site about YanOS, questionnaires by link (no login)
  anything else                 -> empty 404
"""
from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import json
import re
import secrets
import logging
import time
from pathlib import Path

from starlette.requests import Request
from starlette.responses import PlainTextResponse, FileResponse, HTMLResponse, JSONResponse, Response
from starlette.routing import Mount, Route, Router
from starlette.staticfiles import StaticFiles
from starlette.websockets import WebSocket

from . import android_dl, apps, i18n, public_site, reminders, sites
from .forms import Forms
from .admin import WEB, Admin, index
from .auth import Auth, client_ip, origin_ok, request_host
from .bot import Bot
from .config import Config
from .db import DB
from .launcher import Launcher, launcher_index
from .metrics import Metrics
from .projects import Ctl, Project, Registry
from .gamehost import SIGN_HEADER, check_call
from .proxy import Proxy, static_file
from .security import project_key, sign_user
from .staticapps import AppData, StaticApps

log = logging.getLogger("yanos.app")

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
TELEGRAM_FRAMES = "'self' https://web.telegram.org https://*.telegram.org"
ADMIN_HEADERS = [
    (b"content-security-policy",
     ("default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; "
      "img-src 'self' data: https://t.me https://*.telegram.org; connect-src 'self'; "
      f"frame-ancestors {TELEGRAM_FRAMES}; base-uri 'none'; form-action 'self'").encode()),
    (b"referrer-policy", b"no-referrer"),
    (b"x-content-type-options", b"nosniff"),
    (b"x-robots-tag", b"noindex, nofollow"),
]
def framed_by(headers: list, origin: str) -> list:
    """The same headers, with one more origin allowed to show the page in a frame."""
    return [(k, v.replace(b"frame-ancestors ", f"frame-ancestors {origin} ".encode())) if k == b"content-security-policy" else (k, v)
            for k, v in headers]


LAUNCHER_HEADERS = [
    (b"content-security-policy",
     ("default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; "
      "img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; frame-src https:; "
      f"frame-ancestors {TELEGRAM_FRAMES}; base-uri 'none'; form-action 'self'").encode()),
    (b"referrer-policy", b"same-origin"),
    (b"x-content-type-options", b"nosniff"),
    (b"x-robots-tag", b"noindex, nofollow"),
]
SITE_HEADERS = [
    (b"content-security-policy", b"default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; "
                                 b"base-uri 'none'; form-action 'none'; frame-ancestors 'none'"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    (b"x-content-type-options", b"nosniff"),
]
NO_CACHE = [(b"cache-control", b"no-cache")]
COMMON_HEADERS = [(b"referrer-policy", b"strict-origin-when-cross-origin"), (b"x-robots-tag", b"noindex, nofollow")]


def add_headers(app, headers: list[tuple[bytes, bytes]]):
    async def wrapped(scope, receive, send):
        async def send_with(message):
            if message["type"] == "http.response.start":
                existing = {k for k, _ in message.get("headers", [])}
                message["headers"] = list(message.get("headers", [])) + [h for h in headers if h[0] not in existing]
            await send(message)
        await app(scope, receive, send_with)
    return wrapped


async def empty_404(scope, receive, send):
    if scope["type"] == "websocket":
        await send({"type": "websocket.close", "code": 4404})
        return
    await Response(status_code=404)(scope, receive, send)


BIG_BODY = re.compile(r"/(upload|files|media|logo|photo|import|describe|estimate|shot)\b|/api/files/big/|/api/ai/chat|/api/site/")
SMALL_BODY = 2 * 1024 * 1024


def body_limit(app):
    """Bodies over 2 MB are refused except on the routes that take files (they check their own limits)."""
    async def wrapped(scope, receive, send):
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD") or BIG_BODY.search(scope.get("path", "")):
            return await app(scope, receive, send)
        size = int(dict(scope.get("headers") or []).get(b"content-length", b"0") or 0)
        if size > SMALL_BODY:
            return await PlainTextResponse("too large", status_code=413)(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            seen += len(msg.get("body", b""))
            if seen > SMALL_BODY:
                raise RuntimeError("request body too large")
            return msg
        return await app(scope, limited, send)
    return wrapped


# data a game process takes over from the core the first time it starts (game, table) -> columns
EXPORTS = {
    ("blockpost", "pve_profile"): ("tg_id", "xp", "data", "updated"),
    ("realms", "realms_games"): ("id", "data", "status", "players", "updated"),
}


class YanOS:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        t0, marks = time.monotonic(), []                 # how long each part of the start takes (in the log)
        mark = lambda name: marks.append(f"{name} {time.monotonic() - t0:.1f}")  # noqa: E731
        self.db = DB(cfg.data_dir / "core.db")
        mark("db")
        apps.bind(self.db)   # link apps from the admin join the catalogue
        self.registry = Registry(cfg.projects_file, cfg.domain)
        self.ctl = Ctl(cfg.ctl_socket)
        self.auth = Auth(cfg, self.db)
        self.bot = Bot(cfg, self.db, self.registry, self.ctl)
        if self.bot.enabled:
            self.auth.on_push = self.bot.login_push                    # "confirm on my phone" on the login page
        mark("bot")
        self.metrics = Metrics(cfg, self.registry, notify=self.bot.notify, ctl=self.ctl, db=self.db)
        self.bot.metrics = self.metrics
        self.proxy = Proxy()
        mark("metrics")
        self.admin = Admin(cfg, self.db, self.auth, self.registry, self.metrics, self.ctl, self.bot)
        self.forms = self.admin.forms = Forms(cfg, self.bot)   # questionnaires at forms.<domain>, links in the admin
        self.static = StaticApps(cfg, self.db)
        self.appdata = AppData(cfg, self.db, self.static)    # data and files of the YanOS Edition apps (puter.js)
        mark("admin")
        self.launcher = Launcher(cfg, self.db, self.auth, self.registry, self.bot)
        mark("launcher")
        self.launcher.proxy = self.proxy              # games that run as their own projects are reached through it
        self.launcher.appdata = self.appdata          # "remove with data" also wipes an app's own files
        from .plexsrc import PlexSource
        self.plexsrc = PlexSource(cfg, self.db, self.bot, self.launcher.tgstream)   # the owner's Plex library, for the Pi only
        from .browser import Browser

        async def saved(row):                       # a download into "Plex/…": Plex sees it at once
            if (row.get("folder") or "").startswith("Plex"):
                await self.plexsrc.refresh()
        self.browser = self.launcher.browser = Browser(cfg, self.db, self.bot, saved)
        from .torrents import Torrents
        self.torrents = self.browser.torrents = Torrents(cfg, self.db, self.bot, saved)   # Transmission on the Pi -> Drive
        self.admin.devs = self.launcher.devs          # developer accounts and app review in the admin
        self.launcher.devs.metrics, self.launcher.devs.registry = self.metrics, self.registry
        from .push import Push
        self.bot.push = self.launcher.push = Push(cfg, self.db)       # notifications on the device, see push.py
        mark("push")
        self._tasks: list[asyncio.Task] = []

        self.internal = add_headers(Router([
            Route("/_yanos/health", self.health),
            Route("/_yanos/internal", self.internal_call, methods=["POST"]),
            Route("/_yanos/tg.css", lambda r: FileResponse(WEB / "tg.css", headers={"cache-control": "no-cache"})),
            Route("/_yanos/tg.js", lambda r: FileResponse(WEB / "tg.js", headers={"cache-control": "no-cache"})),
            Route("/_yanos/icons.js", lambda r: FileResponse(WEB / "launcher" / "icons.js", headers={"cache-control": "no-cache"})),
            Route("/_yanos/gate.js", lambda r: FileResponse(WEB / "gate.js", headers={"cache-control": "no-cache"})),
            Route("/_yanos/sdk.js", lambda r: FileResponse(WEB / "sdk.js", headers={"cache-control": "no-cache"})),
            Route("/_yanos/puter.js", lambda r: FileResponse(WEB / "puter.js", headers={"cache-control": "no-cache"})),
            Route("/_yanos/app-icon/{id}", self.app_icon),
            Route("/_yanos/logo.svg", lambda r: FileResponse(WEB / "logo.svg", headers={"cache-control": "no-cache"})),
            Route("/_yanos/intro.mp3", lambda r: FileResponse(WEB / "intro.mp3", media_type="audio/mpeg", headers={"cache-control": "public, max-age=86400"})
                  if (WEB / "intro.mp3").is_file() else Response(status_code=404)),
            Route("/_yanos/icon-180.png", lambda r: FileResponse(WEB / "icon-180.png", headers={"cache-control": "no-cache"})),
            Route("/_yanos/icon-192.png", lambda r: FileResponse(WEB / "icon-192.png", headers={"cache-control": "no-cache"})),
            Route("/_yanos/auth/telegram", self.auth.telegram, methods=["POST"]),
            Route("/_yanos/auth/start", self.auth.start, methods=["POST"]),
            Route("/_yanos/auth/poll", self.auth.poll, methods=["POST"]),
            Route("/_yanos/auth/push", self.auth.push, methods=["POST"]),
            Route("/_yanos/auth/logout", self.auth.logout, methods=["POST"]),
            Route("/_yanos/auth/sso", self.auth.sso),
            Route("/_yanos/i18n/{lang}.json", self.translations),
        ], default=empty_404), COMMON_HEADERS)
        self.launcher_app = add_headers(Router(
            self.launcher.routes() + [Route("/", self.launcher_index),
                                      Mount("/static", add_headers(StaticFiles(directory=WEB / "launcher"), NO_CACHE))],
            default=empty_404), LAUNCHER_HEADERS)
        self.admin_app = add_headers(Router(
            self.admin.routes() + [Route("/", self.admin_index), Mount("/static", add_headers(StaticFiles(directory=WEB / "admin"), NO_CACHE))],
            default=empty_404), framed_by(ADMIN_HEADERS, f"https://{cfg.launcher}"))  # the admin opens inside YanOS (music keeps playing)
        mark("routes")
        logging.getLogger("yanos.core").info("start: %s", ", ".join(marks))

    # --- ASGI ----------------------------------------------------------------------
    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            return await self.lifespan(scope, receive, send)
        host = request_host(scope)
        path = scope.get("path", "")
        if host == self.browser.host and scope["type"] in ("http", "websocket") and not path.startswith("/_yanos/"):
            return await self.browser(scope, receive, send)            # the owner's browser (its own address)
        if path.startswith("/_yanos/plexsrc/") and scope["type"] == "http":
            return await self.plexsrc(scope, receive, send)            # only from the Pi itself, with its token
        if path.startswith("/_yanos/app/") and host.startswith("play-") and scope["type"] == "http":
            return await self.appdata(scope, receive, send)            # an app's own data and files (puter.js)
        if path.startswith("/_yanos/"):
            return await self.internal(scope, receive, send)
        if host == self.cfg.admin_host:
            return await self.admin_app(scope, receive, send)
        if host == self.launcher.host:
            return await body_limit(self.launcher_app)(scope, receive, send)
        if host.startswith("play-") and scope["type"] == "http":       # apps without a server (staticapps.py)
            return await self.static.serve(scope, receive, send)
        if host == f"yanos.{self.cfg.domain}":                        # the public site about YanOS (site/)
            if scope["type"] == "http" and android_dl.handles(path):    # its Android downloads (android_dl.py)
                return await android_dl.serve(scope, receive, send, self.cfg.data_dir / "android", self.db, self.bot.notify)
            return await public_site.serve(scope, receive, send)
        if host == self.forms.host:                                   # questionnaires by link (forms.py)
            return await self.forms.serve(scope, receive, send)
        project = self.registry.by_host(host)
        if project:
            return await self.project(project, scope, receive, send)
        site = self.site_for(host)
        if site and scope["type"] == "http":
            return await add_headers(self.site_page, SITE_HEADERS)(scope, receive, send)
        return await empty_404(scope, receive, send)

    async def lifespan(self, scope, receive, send):
        while True:
            msg = await receive()
            if msg["type"] == "lifespan.startup":
                if self.cfg.background:
                    self._tasks = [asyncio.create_task(self.metrics.run()), asyncio.create_task(self.bot.run()),
                                   asyncio.create_task(self._housekeeping()),
                                   asyncio.create_task(reminders.run(self.db, self.bot)),
                                   asyncio.create_task(self.launcher.mail.run()),
                                   asyncio.create_task(self.bot.upload_mode.run()),
                                   asyncio.create_task(self._announce_release()),
                                   asyncio.create_task(self.torrents.run())]
                await send({"type": "lifespan.startup.complete"})
            elif msg["type"] == "lifespan.shutdown":
                for t in self._tasks:
                    t.cancel()
                for t in self._tasks:
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await t
                await asyncio.to_thread(self.db.checkpoint, True)   # a small log for the next start
                await self.proxy.close()
                await self.bot.close()
                await send({"type": "lifespan.shutdown.complete"})
                return

    async def _announce_release(self):
        """A new release becomes one notice for everybody — once the core answers and the disk is calm again."""
        from .launcher import RELEASE
        await asyncio.sleep(30)
        await asyncio.to_thread(self.launcher.notices.release, RELEASE)

    async def _housekeeping(self):
        await asyncio.sleep(20)                           # after the start: the log left over is copied in the background
        n = 0
        while True:
            await asyncio.to_thread(self.db.checkpoint, n % 12 == 0)
            if n % 12 == 0:
                self.db.purge_expired()
            n += 1
            await asyncio.sleep(300)

    # --- handlers ------------------------------------------------------------------
    async def health(self, request: Request) -> Response:
        return JSONResponse({"ok": True, "bot": self.bot.enabled, "projects": len(self.registry.all())})

    async def internal_call(self, request: Request) -> Response:
        """Calls from YanOS's own game processes on this Pi (gamehost.py): results for leaderboards and achievements,
        data moved over from the core. Only straight from the Pi (never through the tunnel) and signed with the
        project's key; a project may only speak for its own game."""
        if request.headers.get("cf-connecting-ip") or not request.client or request.client.host not in ("127.0.0.1", "::1"):
            return Response(status_code=404)
        body = await request.body()
        if len(body) > 64 * 1024:
            return Response(status_code=413)

        def key_for(name: str):
            p = self.registry.get(name)
            return project_key(self.cfg.master_key, name) if p and p.extra.get("app") else None
        name = check_call(key_for, request.headers.get(SIGN_HEADER, ""), body)
        if not name:
            return Response(status_code=403)
        game = self.registry.get(name).extra["app"]
        try:
            msg = json.loads(body)
            call, a = msg["call"], msg.get("args") or {}
        except (ValueError, KeyError, TypeError):
            return Response(status_code=400)
        games = self.launcher.games
        if call == "games.record" and a.get("game") == game:
            games.record(int(a["uid"]), game, str(a["board"])[:24], float(a["score"]), int(a.get("level") or 0), bool(a.get("add")))
            return JSONResponse({"ok": True})
        if call == "export" and (game, a.get("table")) in EXPORTS:
            cols = EXPORTS[(game, a["table"])]
            rows = self.db._q(f"SELECT {', '.join(cols)} FROM {a['table']}")
            return JSONResponse({"cols": cols, "rows": [list(r) for r in rows]})
        if call == "notice" and game == "realms":
            self.launcher.notices.add(int(a["uid"]), str(a["kind"])[:24], a.get("data") or {}, str(a.get("url") or "")[:200])
            return JSONResponse({"ok": True})
        return Response(status_code=400)

    async def admin_index(self, request: Request) -> Response:
        if not self.auth.is_owner(self.auth.current_user(request)):
            return gate_page()
        return await index(request)

    async def translations(self, request: Request) -> Response:
        return JSONResponse(i18n.table(request.path_params["lang"]), headers={"cache-control": "no-cache"})

    async def app_icon(self, request: Request) -> Response:
        """The picture icon of an app without a server (it is not secret: anyone may load it)."""
        p = self.static.icon_path(request.path_params["id"])
        if not p:
            return Response(status_code=404)
        mime = {".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg"}.get(p.suffix, "application/octet-stream")
        return FileResponse(p, media_type=mime, headers={"cache-control": "public, max-age=604800", "x-content-type-options": "nosniff",
                                                         "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"})

    async def launcher_index(self, request: Request) -> Response:
        if not self.auth.current_user(request):
            return gate_page()
        return await launcher_index(request)

    def allowed(self, user: dict | None, project: Project) -> bool:
        """Owner, or whoever the owner gave access to the project's app (groups / people)."""
        if not user:
            return False
        return self.auth.is_owner(user) or self.db.can_use(f"p.{project.name}", user["tg_id"])

    @staticmethod
    def open_path(project: Project, request: Request) -> bool:
        """A GET under one of the project's open_paths (yanos-apply checked their form)."""
        prefixes = project.extra.get("open_paths") or ()
        path = request.url.path
        return (project.type == "web" and request.method in SAFE_METHODS and ".." not in path and "%" not in path
                and any(path.startswith(x) for x in prefixes))

    def user_header(self, user: dict, project: Project) -> str:
        role = "owner" if self.auth.is_owner(user) else "member"
        return sign_user(project_key(self.cfg.master_key, project.name),
                         {"id": user["tg_id"], "yanos_id": user.get("yanos_id") or "", "name": user.get("first_name", ""),
                          "nick": user.get("nickname") or user.get("first_name", ""),         # the name in games (projects/cubes)
                          "username": user.get("username", ""), "lang": i18n.user_lang(user), "role": role,
                          "groups": self.db.user_groups(user["tg_id"])})

    # --- personal public sites ---------------------------------------------------------
    def site_for(self, host: str) -> dict | None:
        suffix = "." + self.cfg.domain
        if not host.endswith(suffix):
            return None
        site = self.db.site(host[: -len(suffix)])
        return site if site and site["status"] == "approved" and site["published"] else None

    async def site_page(self, scope, receive, send):
        request = Request(scope, receive)
        host = request_host(scope)
        site = self.site_for(host)
        if not site:
            return await empty_404(scope, receive, send)
        draft = json.loads(site["published"])
        base = f"https://{host}"
        path = request.url.path
        posts_rows = self.db.posts(site["slug"], published_only=True)
        if path == "/robots.txt":
            noindex = (draft.get("integrations") or {}).get("noindex")
            return await Response(f"User-agent: *\n{'Disallow: /' if noindex else 'Allow: /'}\nSitemap: {base}/sitemap.xml\n",
                                  media_type="text/plain")(scope, receive, send)
        if path == "/ads.txt":
            txt = sites.ads_txt(draft)
            if not txt:
                return await empty_404(scope, receive, send)
            return await Response(txt, media_type="text/plain")(scope, receive, send)
        if path == "/sitemap.xml":
            posts = [sites.post_view(p, draft["default_lang"], draft["default_lang"]) for p in posts_rows]
            return await Response(sites.sitemap(draft, base, posts), media_type="application/xml")(scope, receive, send)
        if path == "/llms.txt":
            by_lang = {lg: [sites.post_view(p, lg, draft["default_lang"]) for p in posts_rows] for lg in draft["langs"]}
            return await Response(sites.llms_txt(draft, base, by_lang), media_type="text/plain; charset=utf-8")(
                scope, receive, send)
        if path.startswith("/media/"):   # images the owner put on the site from Drive
            f = self.db.file(path[7:])
            if not f or f["owner"] != site["owner"] or not f.get("public"):
                return await empty_404(scope, receive, send)
            try:
                local = await self.launcher.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))
            except Exception:  # noqa: BLE001
                return await Response(status_code=502)(scope, receive, send)
            return await FileResponse(local, media_type=f["mime"] or "image/jpeg",
                                      headers={"cache-control": "public, max-age=86400"})(scope, receive, send)
        parts = [x for x in path.split("/") if x]
        if not parts or parts[0] not in draft["langs"]:
            lang = sites.pick_lang(draft, None, request.headers.get("accept-language"))
            if parts and parts[0] in i18n.LANGS:  # a language this site does not have
                return await empty_404(scope, receive, send)
            return await Response(status_code=302, headers={"location": f"/{lang}/"})(scope, receive, send)
        lang = parts[0]
        nonce = secrets.token_urlsafe(12)
        if len(parts) == 1:
            posts = [sites.post_view(p, lang, draft["default_lang"]) for p in posts_rows]
            page = sites.render_home(draft, lang, base, posts, self.cfg.bot_username, nonce=nonce)
        elif len(parts) == 3 and parts[1] == "blog":
            row = self.db.post_by_slug(site["slug"], parts[2])
            if not row:
                return await empty_404(scope, receive, send)
            page = sites.render_post(draft, lang, base, sites.post_view(row, lang, draft["default_lang"]), nonce=nonce)
        else:
            return await empty_404(scope, receive, send)
        self._count_visit(request, site["slug"], host, path, lang)
        await Response(page, media_type="text/html; charset=utf-8",
                       headers={"cache-control": "private, max-age=60" if sites.needs_scripts(draft) else "public, max-age=60",
                                "content-security-policy": sites.site_csp(draft, nonce)})(scope, receive, send)

    def _count_visit(self, request: Request, slug: str, host: str, path: str, lang: str) -> None:
        ua = request.headers.get("user-agent", "")
        if not ua or sites.BOT_UA.search(ua):
            return
        day = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        vhash = sites.visitor_hash(self.cfg.master_key, day, client_ip(request), ua)
        self.db.hit(slug, day, path, vhash, sites.ref_host(request.headers.get("referer"), host), lang)

    async def project(self, p: Project, scope, receive, send):
        user = self.auth.current_user(scope)
        if scope["type"] == "websocket":
            ws = WebSocket(scope, receive, send)
            if not self.allowed(user, p) or p.type not in ("web", "external"):
                await send({"type": "websocket.close", "code": 4403})
                return
            ip = ws.headers.get("cf-connecting-ip", "") if p.type != "external" else ""
            return await self.proxy.websocket(ws, p, self.user_header(user, p), ip, request_host(scope))

        request = Request(scope, receive)
        if self.open_path(p, request):
            # the project signs these clients in itself (open_paths in its yanos.toml): read-only, and it learns who
            # the visitor is only when YanOS would have let them in anyway
            header = self.user_header(user, p) if self.allowed(user, p) else ""
            resp = await self.proxy.http(request, p, header, client_ip(request), request_host(scope))
            return await add_headers(resp, COMMON_HEADERS)(scope, receive, send)
        if user is None:
            wants_html = request.method == "GET" and "text/html" in request.headers.get("accept", "")
            resp = gate_page() if wants_html else Response(status_code=401)
            return await add_headers(resp, COMMON_HEADERS)(scope, receive, send)
        if not self.allowed(user, p):
            return await empty_404(scope, receive, send)
        if request.method not in SAFE_METHODS and not origin_ok(request):
            return await Response(status_code=403)(scope, receive, send)
        if p.type == "static":
            resp = static_file(self.cfg.projects_root, p, request.url.path)
        else:
            # an external service (built to listen only on the Pi, like the game's admin panel) is reached only through
            # the YanOS login, so it sees the visit as coming from the Pi itself, not the visitor's address
            ip = client_ip(request) if p.type != "external" else ""
            resp = await self.proxy.http(request, p, self.user_header(user, p), ip, request_host(scope))
        await add_headers(resp, COMMON_HEADERS)(scope, receive, send)


def gate_page() -> Response:
    from .launcher import VERSION
    html = (Path(WEB) / "gate.html").read_text(encoding="utf-8").replace("__V__", VERSION)
    return HTMLResponse(html, status_code=401, headers={"cache-control": "no-store", "referrer-policy": "no-referrer"})
