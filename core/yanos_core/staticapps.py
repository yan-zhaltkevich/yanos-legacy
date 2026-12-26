"""Apps without a server (games like Minesweeper or Solitaire, small tools): a ZIP with index.html uploaded in the admin.

Each one gets its own address https://play-<slug>.<domain>/ (its own origin: it can not read YanOS cookies or data) and
opens inside YanOS like the other apps, so the music keeps playing. It talks to YanOS only through the SDK
(/_yanos/sdk.js on its own address): the launcher answers postMessage calls from that frame — who plays, saved data,
leaderboards, close — and checks that the message really comes from that app's frame and origin.

Only people who may use the app get in (free for them, bought, subscription, gift): the launcher asks for a ticket
(valid 2 minutes) and opens https://play-<slug>.<domain>/?t=<ticket>; the app's address turns it into its own cookie
(12 hours, only for that address) and checks the right to use the app again every time a page is opened.

Manifest yanos.json in the ZIP (all optional): {"id": "minesweeper", "title": {"en": "Minesweeper", "ru": "Сапёр"},
"icon": "💣", "category": "apps", "description": {"en": "…"}, "version": "1.0"}. See APPS.md.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import mimetypes
import os
import posixpath
import re
import secrets
import shutil
import time
import zipfile
from pathlib import Path

from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.routing import Route

ZIP_LIMIT = 60 * 1024 * 1024
UNPACKED_LIMIT = 200 * 1024 * 1024
MAX_FILES = 3000
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$")
CATS = ("productivity", "finance", "health", "files", "social", "ai", "web", "apps", "games", "business")
VALUE_LIMIT = 64 * 1024
ICON_LIMIT = 512 * 1024
KEEP_VERSIONS = 5
CDN = "https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com"


TICKET_TTL = 120
LANGS = ("en", "pl", "ru", "uk")
COOKIE = "yanos_play"
COOKIE_TTL = 12 * 3600


class AppError(Exception):
    pass


def _key(master: bytes) -> bytes:
    from .security import derive_key
    return derive_key(master, "play:v1")


def sign(master: bytes, data: dict) -> str:
    raw = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode()).decode().rstrip("=")
    return raw + "." + hmac.new(_key(master), raw.encode(), hashlib.sha256).hexdigest()


def verify(master: bytes, token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    raw, sig = token.rsplit(".", 1)
    if not hmac.compare_digest(hmac.new(_key(master), raw.encode(), hashlib.sha256).hexdigest(), sig):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    except ValueError:
        return None
    return data if isinstance(data, dict) and data.get("e", 0) > time.time() else None


DENIED = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>YanOS</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 -apple-system,system-ui,sans-serif;background:#f4f4f6;color:#121216;text-align:center}
@media (prefers-color-scheme:dark){body{background:#0f1012;color:#f1f1f3}}a{color:#2f6fed}</style></head>
<body><div><p>Open this app from YanOS.<br>Откройте приложение в YanOS.</p><p><a href="https://{launcher}/" target="_top">YanOS</a></p></div></body></html>"""


def slugify(s: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:32].strip("-")
    return s or "app"


def headers(launcher_host: str, allow_eval: bool = False) -> dict:
    """What an app page may do: its own files and well-known CDNs, inside YanOS only, no forms, no other sites.
    allow_eval ("eval": true in yanos.json): code made at run time (new Function), which some big editors need; the app
    still reaches nothing but its own address."""
    ev = " 'unsafe-eval'" if allow_eval else ""
    return {"content-security-policy": (f"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'{ev} {CDN}; "
                                        f"style-src 'self' 'unsafe-inline' {CDN} https://fonts.googleapis.com; font-src 'self' data: {CDN} https://fonts.gstatic.com; "
                                        f"img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' data: blob: {CDN}; worker-src 'self' blob:; "
                                        f"frame-ancestors https://{launcher_host}; form-action 'none'; base-uri 'none'"),
            "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex"}


def _credits(c) -> dict | None:
    """YanOS Edition apps: {"edition": "YanOS Edition", "by": "…", "license": "MIT", "source": "https://…", "license_url": "…"}."""
    if not isinstance(c, dict):
        return None
    out = {k: str(c[k])[:200] for k in ("edition", "by", "license", "source", "license_url", "source_zip") if isinstance(c.get(k), str) and c[k].strip()}
    for k in ("source", "license_url"):
        if k in out and not out[k].startswith("https://"):
            del out[k]
    if "source_zip" in out and not re.fullmatch(r"[\w.\-]+\.zip", out["source_zip"]):
        del out["source_zip"]
    return out or None


class StaticApps:
    def __init__(self, cfg, db):
        self.cfg, self.db = cfg, db
        self.root = Path(cfg.data_dir) / "apps"

    # --- installing ------------------------------------------------------------------------
    def install(self, data: bytes, app_id: str | None = None, same_id_updates: bool = False) -> dict:
        """same_id_updates (the owner's uploads only): a ZIP whose yanos.json id is an app already here becomes its new
        version instead of a second copy, so a folder of ZIPs can be uploaded again and again."""
        if len(data) > ZIP_LIMIT:
            raise AppError("too_large")
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            raise AppError("bad_zip") from None
        infos = [i for i in z.infolist() if not i.is_dir()]
        if not infos or len(infos) > MAX_FILES or sum(i.file_size for i in infos) > UNPACKED_LIMIT:
            raise AppError("too_large" if infos else "empty")
        names = [i.filename.replace("\\", "/") for i in infos]
        # everything may sit in one top folder (zipping a folder does that)
        tops = {n.split("/", 1)[0] for n in names}
        prefix = next(iter(tops)) + "/" if len(tops) == 1 and all("/" in n for n in names) else ""
        if prefix + "index.html" not in names:
            raise AppError("no_index")
        manifest = {}
        if prefix + "yanos.json" in names:
            try:
                manifest = json.loads(z.read(prefix + "yanos.json").decode("utf-8-sig"))
            except (ValueError, UnicodeDecodeError):
                raise AppError("bad_manifest") from None
            if not isinstance(manifest, dict):
                raise AppError("bad_manifest")
        if not app_id and same_id_updates and manifest.get("id"):
            want = slugify(str(manifest["id"]))
            app_id = next((c["id"] for c in self.db.custom_apps() if c.get("kind") == "static" and c.get("slug") == want), None)
        old = next((c for c in self.db.custom_apps() if c["id"] == app_id), None) if app_id else None
        if app_id and (not old or old.get("kind") != "static"):
            raise AppError("not_found")

        def per_lang(v, n):
            if isinstance(v, str):
                return {"en": v[:n]} if v.strip() else {}
            return {k: str(t)[:n] for k, t in (v or {}).items() if k in ("en", "pl", "ru", "uk") and str(t).strip()} if isinstance(v, dict) else {}
        title = per_lang(manifest.get("title"), 40) or (old or {}).get("title") or {"en": prefix.strip("/") or "App"}
        slug = (old or {}).get("slug") or slugify(str(manifest.get("id") or next(iter(title.values()))))
        if not old:
            taken = {c.get("slug") for c in self.db.custom_apps()}
            base, n = slug, 2
            while slug in taken:
                slug, n = f"{base[:28]}-{n}", n + 1
        version = time.strftime("%Y%m%d%H%M%S") + secrets.token_hex(2)
        dest = self.root / slug / version
        dest.mkdir(parents=True, exist_ok=True)
        try:
            for info, name in zip(infos, names):
                rel = posixpath.normpath(name[len(prefix):])
                if rel.startswith("../") or rel.startswith("/") or rel == ".." or ":" in rel:
                    raise AppError("bad_path")
                target = dest / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                with z.open(info) as src, open(target, "wb") as out:
                    shutil.copyfileobj(src, out)
        except AppError:
            shutil.rmtree(dest, ignore_errors=True)
            raise
        icon = str(manifest.get("icon") or (old or {}).get("icon") or "🧩")[:8]
        if re.fullmatch(r"[\w.\-/]+", icon):           # a file name ("icon.svg") or a word, not an emoji: the picture shows instead
            icon = "🧩"
        # a picture for the icon: icon.png / icon.svg / icon.webp in the ZIP (or uploaded later in the admin)
        icon_file, icon_v = (old or {}).get("icon_file", ""), (old or {}).get("icon_v", 0)
        for name in ("icon.png", "icon.svg", "icon.webp", "icon.jpg"):
            if (dest / name).is_file() and (dest / name).stat().st_size <= ICON_LIMIT:
                shutil.copyfile(dest / name, self.root / slug / ("_icon" + Path(name).suffix))
                icon_file, icon_v = "_icon" + Path(name).suffix, int(time.time())
                break
        versions = [x for x in (old or {}).get("versions", []) if isinstance(x, dict)] + \
            [{"v": version, "app_version": str(manifest.get("version") or "")[:20], "at": int(time.time()), "size": len(data)}]
        cat = manifest.get("category") if manifest.get("category") in CATS else (old or {}).get("category", "apps")
        app_id = app_id or "x." + slug
        info = {"kind": "static", "slug": slug, "version": version, "title": title, "icon": icon, "category": cat,
                "url": f"https://play-{slug}.{self.cfg.domain}/", "open_in": "frame", "size": len(data),
                "desc": per_lang(manifest.get("description"), 160), "app_version": str(manifest.get("version") or "")[:20],
                "icon_file": icon_file, "icon_v": icon_v, "versions": versions[-KEEP_VERSIONS:],
                "needs": manifest.get("needs") if manifest.get("needs") in ("desktop", "phone", "both", "landscape") else "",
                "credits": _credits(manifest.get("credits")), "eval": manifest.get("eval") is True}
        self.db.put_custom_app(app_id, info)
        keep = {x["v"] for x in info["versions"]}        # the last versions stay for a rollback, older ones go
        for p in (self.root / slug).iterdir():
            if p.is_dir() and p.name not in keep:
                shutil.rmtree(p, ignore_errors=True)
        return {"id": app_id, **info}

    def rollback(self, app_id: str, version: str) -> dict:
        app = next((c for c in self.db.custom_apps() if c["id"] == app_id and c.get("kind") == "static"), None)
        if not app or not any(x.get("v") == version for x in app.get("versions", [])) or not (self.root / app["slug"] / version).is_dir():
            raise AppError("not_found")
        v = next(x for x in app["versions"] if x["v"] == version)
        data = {k: val for k, val in app.items() if k != "id"}
        data.update(version=version, app_version=v.get("app_version", ""))
        self.db.put_custom_app(app_id, data)
        return data

    def set_icon(self, app_id: str, body: bytes, mime: str) -> dict:
        app = next((c for c in self.db.custom_apps() if c["id"] == app_id and c.get("kind") == "static"), None)
        ext = {"image/png": ".png", "image/svg+xml": ".svg", "image/webp": ".webp", "image/jpeg": ".jpg"}.get(mime)
        if not app or not ext:
            raise AppError("bad_icon")
        if not body or len(body) > ICON_LIMIT:
            raise AppError("too_large")
        for old in (self.root / app["slug"]).glob("_icon.*"):
            old.unlink(missing_ok=True)
        (self.root / app["slug"] / ("_icon" + ext)).write_bytes(body)
        data = {k: val for k, val in app.items() if k != "id"}
        data.update(icon_file="_icon" + ext, icon_v=int(time.time()))
        self.db.put_custom_app(app_id, data)
        return data

    def icon_path(self, app_id: str) -> Path | None:
        app = next((c for c in self.db.custom_apps() if c["id"] == app_id and c.get("kind") == "static"), None)
        if not app or not app.get("icon_file") or not SLUG_RE.match(app.get("slug", "")):
            return None
        p = self.root / app["slug"] / app["icon_file"]
        return p if p.is_file() else None

    def remove(self, app: dict) -> None:
        if app.get("kind") == "static" and app.get("slug") and SLUG_RE.match(app["slug"]):
            shutil.rmtree(self.root / app["slug"], ignore_errors=True)

    # --- serving play-<slug>.<domain> -----------------------------------------------------------
    def app_for_host(self, host: str) -> dict | None:
        suffix = "." + self.cfg.domain
        if not host.startswith("play-") or not host.endswith(suffix):
            return None
        slug = host[5:-len(suffix)]
        return next((c for c in self.db.custom_apps() if c.get("kind") == "static" and c.get("slug") == slug), None)

    def allowed(self, app_id: str, uid: int) -> bool:
        from .apps import can_use
        return can_use(self.db, app_id, uid, uid == self.cfg.owner_id)

    async def serve(self, scope, receive, send) -> None:
        from .app import request_host          # late import: app.py imports this module
        request = Request(scope, receive)
        app = self.app_for_host(request_host(scope))
        hdrs = headers(self.cfg.launcher, bool(app and app.get("eval")))
        if not app or request.method not in ("GET", "HEAD"):
            return await Response(status_code=404)(scope, receive, send)
        ticket = verify(self.cfg.master_key, request.query_params.get("t"))
        if ticket and ticket.get("a") == app["id"] and self.allowed(app["id"], int(ticket.get("u", 0))):
            # the launcher's ticket becomes this address's own cookie; the ticket leaves the address bar
            resp = RedirectResponse(request.url.path or "/", status_code=302, headers=hdrs)
            resp.set_cookie(COOKIE, sign(self.cfg.master_key, {"u": ticket["u"], "a": app["id"], "e": int(time.time()) + COOKIE_TTL}),
                            max_age=COOKIE_TTL, httponly=True, secure=True, samesite="lax", path="/")
            if ticket.get("l") in LANGS:                  # the person's language, readable by the page (YanOS Edition apps start in it)
                resp.set_cookie("yanos_lang", ticket["l"], max_age=COOKIE_TTL, secure=True, samesite="lax", path="/")
            return await resp(scope, receive, send)
        seat = verify(self.cfg.master_key, request.cookies.get(COOKIE))
        is_page = not request.url.path.strip("/") or request.url.path.endswith((".html", "/"))
        if not seat or seat.get("a") != app["id"] or (is_page and not self.allowed(app["id"], int(seat.get("u", 0)))):
            return await HTMLResponse(DENIED.replace("{launcher}", self.cfg.launcher), status_code=403, headers=hdrs)(scope, receive, send)
        base = (self.root / app["slug"] / app["version"]).resolve()
        rel = posixpath.normpath(request.url.path.lstrip("/")) if request.url.path.strip("/") else "index.html"
        path = (base / rel).resolve()
        if base not in path.parents and path != base:
            return await Response(status_code=404)(scope, receive, send)
        if path.is_dir():
            path = path / "index.html"
        if not path.is_file():
            return await Response(status_code=404, headers=hdrs)(scope, receive, send)
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".wasm":
            mime = "application/wasm"
        cache = "no-cache" if path.name == "index.html" else "public, max-age=3600"
        await FileResponse(path, media_type=mime, headers={**hdrs, "cache-control": cache})(scope, receive, send)


KV_VALUE_LIMIT = 1024 * 1024          # one value of the app's own key-value store (puter.kv)
KV_KEYS = 10000
FILE_LIMIT = 95 * 1024 * 1024         # one file (the tunnel takes 100 MB a request)
FILES_QUOTA = 512 * 1024 * 1024       # all files of one person in one app; bigger things go to the Telegram drive
VPATH_RE = re.compile(r"^[^\x00-\x1f\\:*?\"<>|]{1,1024}$")
TMP = ".yanos-tmp-"


class AppData:
    """The app's own data on its own address, for apps made for Puter (YanOS Edition, see tools/puter-apps).

    /_yanos/puter.js stands in for Puter.js in those apps and keeps their data here: a key-value store
    (/_yanos/app/kv…, in the docs table, collection "kv") and files (/_yanos/app/fs…, on the disk in
    <data>/appfiles/<slug>/<person>/). Only the person whose seat cookie this address gave out reaches them, only
    while they may use the app, and only from the app's own pages: every call carries the X-YanOS-App header (another
    address can not send it without asking first, and nothing answers that question) and a foreign Origin is refused.
    """

    def __init__(self, cfg, db, static: StaticApps):
        self.cfg, self.db, self.static = cfg, db, static
        self.root = Path(cfg.data_dir) / "appfiles"

    # --- who is calling ------------------------------------------------------------------------
    def _seat(self, request: Request) -> tuple[dict, int] | None:
        from .app import request_host
        host = request_host(request.scope)
        app = self.static.app_for_host(host)
        if not app or request.headers.get("x-yanos-app") != "1":
            return None
        origin = request.headers.get("origin")
        if origin and origin.split("://", 1)[-1].split(":")[0].lower() != host:   # behind the tunnel the scheme seen here is not the browser's
            return None
        seat = verify(self.cfg.master_key, request.cookies.get(COOKIE))
        if not seat or seat.get("a") != app["id"]:
            return None
        uid = int(seat.get("u", 0))
        return (app, uid) if self.static.allowed(app["id"], uid) else None

    def _dir(self, app: dict, uid: int) -> Path:
        return self.root / app["slug"] / str(uid)

    def _path(self, app: dict, uid: int, vpath: str | None) -> Path | None:
        """A virtual path ("/Documents/a.txt") inside the person's own folder of this app, or None."""
        v = (vpath or "/").replace("\\", "/")
        if not VPATH_RE.match(v):
            return None
        parts = [p for p in v.split("/") if p not in ("", ".")]
        if any(p == ".." or len(p) > 255 or p.startswith(TMP) for p in parts):
            return None
        return self._dir(app, uid).joinpath(*parts)

    def _vpath(self, app: dict, uid: int, p: Path) -> str:
        rel = p.relative_to(self._dir(app, uid)).as_posix()
        return "/" + ("" if rel == "." else rel)

    def _stat(self, app: dict, uid: int, p: Path) -> dict:
        st = p.stat()
        d = p.is_dir()
        return {"name": p.name if p != self._dir(app, uid) else "", "path": self._vpath(app, uid, p), "is_dir": d,
                "size": 0 if d else st.st_size, "modified": int(st.st_mtime), "created": int(getattr(st, "st_birthtime", st.st_ctime)),
                "type": None if d else (mimetypes.guess_type(p.name)[0] or "application/octet-stream")}

    def _used(self, app: dict, uid: int) -> int:
        total, stack = 0, [self._dir(app, uid)]
        while stack:
            d = stack.pop()
            try:
                with os.scandir(d) as it:
                    for e in it:
                        if e.is_dir(follow_symlinks=False):
                            stack.append(Path(e.path))
                        elif e.is_file(follow_symlinks=False):
                            total += e.stat().st_size
            except FileNotFoundError:
                pass
        return total

    @staticmethod
    def _err(code: str, status: int) -> JSONResponse:
        return JSONResponse({"error": code}, status_code=status)

    def _dedupe(self, p: Path) -> Path:
        stem, suf, n = p.stem, p.suffix, 1
        while p.exists():
            p = p.with_name(f"{stem} ({n}){suf}")
            n += 1
        return p

    # --- ASGI: /_yanos/app/... on play-<slug>.<domain> ------------------------------------------
    async def __call__(self, scope, receive, send) -> None:
        request = Request(scope, receive)
        seat = self._seat(request)
        if not seat:
            return await self._err("forbidden", 403)(scope, receive, send)
        app, uid = seat
        route = request.url.path[len("/_yanos/app/"):].strip("/")
        handler = {("GET", "me"): self.me, ("GET", "kv"): self.kv_get, ("PUT", "kv"): self.kv_set, ("DELETE", "kv"): self.kv_del,
                   ("GET", "kv/list"): self.kv_list, ("POST", "kv/incr"): self.kv_incr, ("POST", "kv/flush"): self.kv_flush,
                   ("GET", "fs/stat"): self.fs_stat, ("GET", "fs/list"): self.fs_list, ("GET", "fs/file"): self.fs_read,
                   ("HEAD", "fs/file"): self.fs_read, ("PUT", "fs/file"): self.fs_write, ("POST", "fs/mkdir"): self.fs_mkdir,
                   ("POST", "fs/move"): self.fs_move, ("DELETE", "fs"): self.fs_delete, ("GET", "fs/space"): self.fs_space,
                   }.get((request.method, route))
        if not handler:
            return await Response(status_code=404)(scope, receive, send)
        try:
            resp = await handler(request, app, uid)
        except (ValueError, TypeError, AttributeError, KeyError):
            resp = self._err("bad_request", 400)
        except OSError:
            resp = self._err("failed", 500)
        resp.headers["cache-control"] = resp.headers.get("cache-control", "no-store")
        await resp(scope, receive, send)

    async def me(self, request: Request, app: dict, uid: int) -> Response:
        u = self.db.get_user(uid) or {}
        r = self.db._q("SELECT nick FROM game_players WHERE tg_id=?", (uid,))
        name = (r[0][0] if r else "") or "Player"                  # the games nickname, never the Telegram name
        # a stable id for this person in this app only (apps never learn the Telegram id)
        pid = hmac.new(_key(self.cfg.master_key), f"person:{app['id']}:{uid}".encode(), hashlib.sha256).hexdigest()
        lang = (u.get("lang_pref") or u.get("lang") or "en")[:2]
        return JSONResponse({"name": name, "uuid": f"{pid[:8]}-{pid[8:12]}-4{pid[13:16]}-8{pid[17:20]}-{pid[20:32]}",
                             "lang": lang if lang in ("en", "pl", "ru", "uk") else "en", "app": app["slug"]})

    # --- key-value -----------------------------------------------------------------------------
    @staticmethod
    def _key_ok(k: str | None) -> bool:
        return bool(k) and len(k) <= 1024 and "\x00" not in k

    async def kv_get(self, request: Request, app: dict, uid: int) -> Response:
        k = request.query_params.get("k")
        if not self._key_ok(k):
            return self._err("bad_key", 400)
        row = self.db.doc(app["id"], uid, "kv", k)
        return JSONResponse({"value": json.loads(row["data"]) if row else None})

    async def kv_set(self, request: Request, app: dict, uid: int) -> Response:
        k = request.query_params.get("k")
        if not self._key_ok(k):
            return self._err("bad_key", 400)
        body = await request.body()
        if len(body) > KV_VALUE_LIMIT:
            return self._err("value_too_large", 413)
        value = json.loads(body or b"null")
        if self.db.doc(app["id"], uid, "kv", k) is None and \
                self.db._q("SELECT COUNT(*) FROM docs WHERE app=? AND owner=? AND coll='kv'", (app["id"], uid))[0][0] >= KV_KEYS:
            return self._err("too_many_keys", 413)
        self.db.put_doc(app["id"], uid, "kv", k, json.dumps(value, ensure_ascii=False))
        return JSONResponse({"ok": True})

    async def kv_del(self, request: Request, app: dict, uid: int) -> Response:
        k = request.query_params.get("k")
        if not self._key_ok(k):
            return self._err("bad_key", 400)
        self.db.delete_doc(app["id"], uid, "kv", k)
        return JSONResponse({"ok": True})

    async def kv_list(self, request: Request, app: dict, uid: int) -> Response:
        prefix = request.query_params.get("prefix", "")
        like = prefix.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        rows = self.db._q("SELECT id, data FROM docs WHERE app=? AND owner=? AND coll='kv' AND id LIKE ? ESCAPE '\\' ORDER BY id LIMIT ?",
                          (app["id"], uid, like, KV_KEYS))
        if request.query_params.get("values") == "1":
            return JSONResponse({"items": [{"key": r[0], "value": json.loads(r[1])} for r in rows]})
        return JSONResponse({"keys": [r[0] for r in rows]})

    async def kv_incr(self, request: Request, app: dict, uid: int) -> Response:
        b = await request.json()
        k, by = b.get("key"), b.get("by", 1)
        if not self._key_ok(k) or not isinstance(by, (int, float)):
            return self._err("bad_key", 400)
        with self.db._lock:                           # read and write as one step: two tabs counting at once
            row = self.db._conn.execute("SELECT data FROM docs WHERE app=? AND owner=? AND coll='kv' AND id=?", (app["id"], uid, k)).fetchone()
            try:
                cur = float(json.loads(row[0])) if row else 0
            except (TypeError, ValueError):
                cur = 0
            new = cur + by
            new = int(new) if float(new).is_integer() else new
            now = int(time.time())
            self.db._conn.execute("INSERT INTO docs VALUES (?,?,?,?,?,?,?) ON CONFLICT(app, owner, coll, id) DO UPDATE SET data=excluded.data, "
                                  "updated_at=excluded.updated_at", (app["id"], uid, "kv", k, json.dumps(new), now, now))
        return JSONResponse({"value": new})

    async def kv_flush(self, request: Request, app: dict, uid: int) -> Response:
        with self.db._lock:
            self.db._conn.execute("DELETE FROM docs WHERE app=? AND owner=? AND coll='kv'", (app["id"], uid))
        return JSONResponse({"ok": True})

    # --- files ---------------------------------------------------------------------------------
    async def fs_stat(self, request: Request, app: dict, uid: int) -> Response:
        p = self._path(app, uid, request.query_params.get("p"))
        if p is None:
            return self._err("bad_path", 400)
        if p == self._dir(app, uid):
            p.mkdir(parents=True, exist_ok=True)
        if not p.exists():
            return self._err("subject_does_not_exist", 404)
        return JSONResponse(self._stat(app, uid, p))

    async def fs_list(self, request: Request, app: dict, uid: int) -> Response:
        p = self._path(app, uid, request.query_params.get("p"))
        if p is None:
            return self._err("bad_path", 400)
        if p == self._dir(app, uid):
            p.mkdir(parents=True, exist_ok=True)
        if not p.is_dir():
            return self._err("subject_does_not_exist" if not p.exists() else "not_a_directory", 404 if not p.exists() else 400)
        items = [self._stat(app, uid, c) for c in sorted(p.iterdir()) if not c.name.startswith(TMP) and not c.is_symlink()]
        return JSONResponse({"items": items})

    async def fs_read(self, request: Request, app: dict, uid: int) -> Response:
        p = self._path(app, uid, request.query_params.get("p"))
        if p is None or not p.is_file():
            return self._err("subject_does_not_exist", 404)
        mime = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        hdrs = {"cache-control": "no-cache", "x-content-type-options": "nosniff"}
        if mime in ("text/html", "image/svg+xml", "application/xhtml+xml", "text/xml", "application/xml") or request.query_params.get("download"):
            hdrs["content-disposition"] = f"attachment; filename*=UTF-8''{_quote(p.name)}"   # never runs as a page of the app
        return FileResponse(p, media_type=mime, headers=hdrs)

    async def fs_write(self, request: Request, app: dict, uid: int) -> Response:
        q = request.query_params
        p = self._path(app, uid, q.get("p"))
        if p is None or p == self._dir(app, uid):
            return self._err("bad_path", 400)
        if p.is_dir():
            return self._err("item_with_same_name_exists", 409)
        if p.exists():
            if q.get("dedupe") == "1":
                p = self._dedupe(p)
            elif q.get("overwrite") == "0":
                return self._err("item_with_same_name_exists", 409)
        if not p.parent.is_dir():
            if q.get("parents") != "1" and p.parent != self._dir(app, uid):
                return self._err("dest_does_not_exist", 404)
            try:
                p.parent.mkdir(parents=True, exist_ok=True)
            except (FileExistsError, NotADirectoryError):
                return self._err("dest_is_not_a_directory", 400)
        size = int(request.headers.get("content-length") or 0)
        old = p.stat().st_size if p.is_file() else 0
        used = self._used(app, uid)
        if size > FILE_LIMIT:
            return self._err("file_too_large", 413)
        if used - old + size > FILES_QUOTA:
            return self._err("storage_limit_reached", 507)
        tmp = p.with_name(TMP + secrets.token_hex(6))
        seen = 0
        try:
            with open(tmp, "wb") as out:
                async for chunk in request.stream():
                    seen += len(chunk)
                    if seen > FILE_LIMIT or used - old + seen > FILES_QUOTA:
                        raise OverflowError
                    out.write(chunk)
            os.replace(tmp, p)
        except OverflowError:
            tmp.unlink(missing_ok=True)
            return self._err("file_too_large" if seen > FILE_LIMIT else "storage_limit_reached", 413 if seen > FILE_LIMIT else 507)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
        return JSONResponse(self._stat(app, uid, p))

    async def fs_mkdir(self, request: Request, app: dict, uid: int) -> Response:
        b = await request.json()
        p = self._path(app, uid, b.get("p"))
        if p is None or p == self._dir(app, uid):
            return self._err("bad_path", 400)
        if p.exists():
            if b.get("dedupe"):
                p = self._dedupe(p)
            elif p.is_dir() and (b.get("parents") or b.get("exist_ok")):
                return JSONResponse(self._stat(app, uid, p))
            else:
                return self._err("item_with_same_name_exists", 409)
        if not p.parent.is_dir() and not b.get("parents") and p.parent != self._dir(app, uid):
            return self._err("dest_does_not_exist", 404)
        p.mkdir(parents=True, exist_ok=True)
        return JSONResponse(self._stat(app, uid, p))

    async def fs_move(self, request: Request, app: dict, uid: int) -> Response:
        """Rename, move or copy (copy: true). The target is the full new path."""
        b = await request.json()
        src, dst = self._path(app, uid, b.get("from")), self._path(app, uid, b.get("to"))
        home = self._dir(app, uid)
        if src is None or dst is None or src == home or dst == home:
            return self._err("bad_path", 400)
        if not src.exists():
            return self._err("subject_does_not_exist", 404)
        if src == dst or src in dst.parents:
            return self._err("cannot_move_into_itself", 400)
        if dst.exists():
            if b.get("dedupe"):
                dst = self._dedupe(dst)
            elif b.get("overwrite") and dst.is_file() and src.is_file():
                dst.unlink()
            else:
                return self._err("item_with_same_name_exists", 409)
        if not dst.parent.is_dir():
            if not b.get("parents"):
                return self._err("dest_does_not_exist", 404)
            dst.parent.mkdir(parents=True, exist_ok=True)
        if b.get("copy"):
            size = sum(f.stat().st_size for f in src.rglob("*") if f.is_file()) if src.is_dir() else src.stat().st_size
            if self._used(app, uid) + size > FILES_QUOTA:
                return self._err("storage_limit_reached", 507)
            (shutil.copytree if src.is_dir() else shutil.copyfile)(src, dst)
        else:
            os.replace(src, dst)
        return JSONResponse(self._stat(app, uid, dst))

    async def fs_delete(self, request: Request, app: dict, uid: int) -> Response:
        p = self._path(app, uid, request.query_params.get("p"))
        if p is None or p == self._dir(app, uid):
            return self._err("bad_path", 400)
        if not p.exists():
            return self._err("subject_does_not_exist", 404)
        if p.is_dir():
            if any(p.iterdir()) and request.query_params.get("recursive") != "1":
                return self._err("not_empty", 409)
            shutil.rmtree(p)
        else:
            p.unlink()
        return JSONResponse({"ok": True})

    async def fs_space(self, request: Request, app: dict, uid: int) -> Response:
        return JSONResponse({"used": self._used(app, uid), "capacity": FILES_QUOTA})

    # --- for the launcher: what one person keeps in an app, and wiping it ("remove with data") --------------
    def person_usage(self, app: dict, uid: int) -> tuple[int, int]:
        """(files, bytes) of one person in one app."""
        d = self._dir(app, uid)
        n = sum(1 for p in d.rglob("*") if p.is_file()) if d.is_dir() else 0
        return n, self._used(app, uid)

    def purge(self, app: dict, uid: int) -> None:
        if app.get("slug") and SLUG_RE.match(app["slug"]):
            shutil.rmtree(self._dir(app, uid), ignore_errors=True)


def _quote(s: str) -> str:
    from urllib.parse import quote
    return quote(s, safe="")


class SDK:
    """The launcher's side of the SDK: saved data and leaderboards of an app without a server, per user."""

    def __init__(self, db, can_use):
        self.db, self.can_use = db, can_use

    def routes(self, guard, master: bytes = b"") -> list[Route]:
        self.master = master
        r = [Route("/api/sdk/{app}/ticket", self.ticket, methods=["POST"]),
             Route("/api/sdk/{app}/storage/{key}", self.get), Route("/api/sdk/{app}/storage/{key}", self.put, methods=["PUT"]),
             Route("/api/sdk/{app}/scores/{board}", self.top), Route("/api/sdk/{app}/scores/{board}", self.submit, methods=["POST"])]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    async def ticket(self, request: Request) -> Response:
        """A 2-minute pass for opening the app on its own address (see StaticApps.serve)."""
        app = request.path_params["app"]
        if not any(c["id"] == app and c.get("kind") == "static" for c in self.db.custom_apps()) or not self.can_use(request, app):
            return Response(status_code=404)
        try:
            lang = (await request.json()).get("lang")
        except (ValueError, AttributeError):
            lang = None
        data = {"u": request.state.user["tg_id"], "a": app, "e": int(time.time()) + TICKET_TTL}
        if lang in LANGS:
            data["l"] = lang
        return JSONResponse({"t": sign(self.master, data)})

    def _app(self, request: Request) -> str | None:
        app = request.path_params["app"]
        ok = any(c["id"] == app and c.get("kind") == "static" for c in self.db.custom_apps()) and self.can_use(request, app)
        key = request.path_params.get("key") or request.path_params.get("board") or ""
        return app if ok and re.fullmatch(r"[\w.-]{1,64}", key) else None

    async def get(self, request: Request) -> Response:
        app = self._app(request)
        if not app:
            return Response(status_code=404)
        row = self.db.doc(app, request.state.user["tg_id"], "sdk", request.path_params["key"])
        return JSONResponse({"value": json.loads(row["data"]).get("v") if row else None})

    async def put(self, request: Request) -> Response:
        app = self._app(request)
        if not app:
            return Response(status_code=404)
        body = await request.body()
        if len(body) > VALUE_LIMIT:
            return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            value = json.loads(body or b"null")
        except ValueError:
            return Response(status_code=400)
        uid = request.state.user["tg_id"]
        if value is None:
            self.db.delete_doc(app, uid, "sdk", request.path_params["key"])
        else:
            if self.db.count_docs(app, uid) > 500:
                return JSONResponse({"error": "too_many"}, status_code=413)
            self.db.put_doc(app, uid, "sdk", request.path_params["key"], json.dumps({"v": value}, ensure_ascii=False))
        return JSONResponse({"ok": True})

    async def submit(self, request: Request) -> Response:
        app = self._app(request)
        if not app:
            return Response(status_code=404)
        try:
            b = await request.json()
            score = float(b.get("score"))
        except (ValueError, TypeError, AttributeError):
            return Response(status_code=400)
        lower = bool(b.get("lower"))                 # e.g. time in seconds: less is better
        uid, board = request.state.user["tg_id"], request.path_params["board"]
        cur = self.db._q("SELECT score FROM app_scores WHERE app=? AND owner=? AND board=?", (app, uid, board))
        best = cur[0][0] if cur else None
        if best is None or (score < best if lower else score > best):
            self.db._q("INSERT INTO app_scores VALUES (?,?,?,?,?) ON CONFLICT(app, owner, board) DO UPDATE SET score=excluded.score, ts=excluded.ts",
                       (app, uid, board, score, int(time.time())))
            best = score
        return JSONResponse({"best": best})

    async def top(self, request: Request) -> Response:
        app = self._app(request)
        if not app:
            return Response(status_code=404)
        lower = request.query_params.get("lower") == "1"
        rows = self.db._q(f"SELECT owner, score FROM app_scores WHERE app=? AND board=? ORDER BY score {'ASC' if lower else 'DESC'} LIMIT 20",
                          (app, request.path_params["board"]))
        me = request.state.user["tg_id"]

        def name(uid):                                # the games nickname — never the Telegram name
            r = self.db._q("SELECT nick FROM game_players WHERE tg_id=?", (uid,))
            return r[0][0] if r else "Player"
        return JSONResponse({"top": [{"name": name(r[0]), "score": r[1], "me": r[0] == me} for r in rows]})
