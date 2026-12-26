"""Sessions and login.

* Inside Telegram: the page posts Mini App initData -> session.
* In a browser: "Войти через Telegram" -> t.me/<bot>?start=login_<code> -> the user confirms in the bot
  (a 4-digit match code is shown on the page and in the bot) -> the page's poll turns into a session.
* Without Telegram on this device (a browser inside an app, a computer): scan the QR code with the phone, or type
  your @username / YanOS ID and the bot sends the request to your phone; you tap the code you see on the page
  among four (number matching: a request you did not start cannot be confirmed by a lucky tap).

Sessions are per host (`__Host-` cookie, no Domain), so a project can never read the admin session.
Cookies are SameSite=None + Partitioned so that Telegram Web/Desktop iframes work; CSRF is blocked by
Origin checks (and a custom header on the admin API).
"""
from __future__ import annotations

import json
import re
import secrets
import time
from collections import defaultdict, deque

from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from . import qr
from .config import Config
from .db import DB
from .security import hash_token, new_token, verify_init_data

COOKIE = "__Host-yanos"
SESSION_TTL = 30 * 86400
LOGIN_TTL = 300


def client_ip(request: Request) -> str:
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "?")


def request_host(scope_or_request) -> str:
    headers = scope_or_request.headers if isinstance(scope_or_request, Request) else \
        {k.decode().lower(): v.decode() for k, v in scope_or_request.get("headers", [])}
    return (headers.get("host") or "").split(":")[0].lower()


def origin_ok(request: Request) -> bool:
    """Reject cross-site state changes: if the browser sent Origin, it must be this very host."""
    origin = request.headers.get("origin")
    return origin is None or origin == f"https://{request_host(request)}"


class RateLimit:
    def __init__(self, limit: int, window: float):
        self.limit, self.window = limit, window
        self.hits: dict[str, deque] = defaultdict(deque)

    def allow(self, key: str) -> bool:
        now, q = time.monotonic(), self.hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(now)
        return True


class Auth:
    def __init__(self, cfg: Config, db: DB):
        self.cfg, self.db = cfg, db
        self.limit = RateLimit(20, 600)
        self.push_limit = RateLimit(3, 600)          # requests sent to one person's Telegram
        self.on_push = None                          # async (tg_id, code, device) -> None, set by the app (bot.login_push)

    # --- who is this ---------------------------------------------------------------
    def current_user(self, request_or_scope) -> dict | None:
        if isinstance(request_or_scope, Request):
            token = request_or_scope.cookies.get(COOKIE)
        else:
            token = _cookie_from_scope(request_or_scope, COOKIE)
        if not token:
            return None
        sess = self.db.get_session(hash_token(token), request_host(request_or_scope))
        if not sess:
            return None
        user = self.db.get_user(sess["tg_id"])
        if not user:
            return None
        if sess.get("audit_by"):   # support mode: the owner looks at this user's data, read-only
            return dict(user, _audit_by=sess["audit_by"])
        if user["tg_id"] == self.cfg.owner_id:
            user = dict(user, status="approved", role="owner")
        return user if user["status"] == "approved" else None

    def is_owner(self, user: dict | None) -> bool:
        return bool(user) and user["tg_id"] == self.cfg.owner_id and not user.get("_audit_by")

    # --- session cookie --------------------------------------------------------------
    def _session_cookie(self, tg_id: int, host: str, audit_by: int | None = None) -> str:
        token = new_token()
        self.db.create_session(hash_token(token), tg_id, host, 3600 if audit_by else SESSION_TTL, audit_by)
        return f"{COOKIE}={token}; Path=/; Max-Age={SESSION_TTL}; Secure; HttpOnly; SameSite=None; Partitioned"

    def _start_session(self, tg_id: int, host: str) -> Response:
        resp = JSONResponse({"ok": True})
        resp.headers.append("set-cookie", self._session_cookie(tg_id, host))
        return resp

    # --- endpoints (mounted under /_yanos/auth on every host) -------------------------
    async def telegram(self, request: Request) -> Response:
        if not origin_ok(request) or not self.limit.allow("tg:" + client_ip(request)):
            return Response(status_code=403)
        try:
            init_data = (await request.json()).get("initData", "")
        except (ValueError, json.JSONDecodeError):
            return Response(status_code=400)
        tg = verify_init_data(init_data, self.cfg.bot_token)
        if not tg:
            return Response(status_code=403)
        is_owner = tg["id"] == self.cfg.owner_id
        user, _ = self.db.touch_user(tg, status="approved" if is_owner else "pending")
        if not is_owner and user["status"] != "approved":
            return Response(status_code=404)  # silence
        self.db.audit(tg["id"], "login_miniapp", request_host(request))
        return self._start_session(tg["id"], request_host(request))

    async def start(self, request: Request) -> Response:
        if not origin_ok(request) or not self.limit.allow("start:" + client_ip(request)):
            return Response(status_code=429)
        if not self.cfg.bot_username:
            return Response(status_code=503)
        code, secret = new_token(16), new_token(24)
        match = f"{secrets.randbelow(10000):04d}"
        self.db.create_login_code(code, request_host(request), match, hash_token(secret), LOGIN_TTL)
        link = f"https://t.me/{self.cfg.bot_username}?start=login_{code}"
        return JSONResponse({"code": code, "secret": secret, "match": match, "ttl": LOGIN_TTL, "link": link,
                             "qr": qr.svg(link), "push": self.on_push is not None})

    async def push(self, request: Request) -> Response:
        """Send the login request to someone's Telegram (they confirm on the phone). The answer never says
        whether such a person exists."""
        if not origin_ok(request) or not self.limit.allow("push:" + client_ip(request)):
            return Response(status_code=429)
        try:
            body = await request.json()
            code, secret, who = str(body["code"]), str(body["secret"]), str(body.get("who") or "")
        except (ValueError, KeyError, TypeError):
            return Response(status_code=400)
        row = self.db.get_login_code(code)
        if not row or row["used"] or row["tg_id"] is not None or row["host"] != request_host(request) \
                or not secrets.compare_digest(row["secret_hash"], hash_token(secret)):
            return Response(status_code=410)
        uid = self.db.find_login_user(who, self.cfg.owner_id)
        if uid and self.on_push and self.push_limit.allow(f"to:{uid}"):
            await self.on_push(uid, code, device_name(request))
        return JSONResponse({"ok": True})

    async def poll(self, request: Request) -> Response:
        if not origin_ok(request):
            return Response(status_code=403)
        try:
            body = await request.json()
            code, secret = str(body["code"]), str(body["secret"])
        except (ValueError, KeyError, TypeError):
            return Response(status_code=400)
        row = self.db.get_login_code(code)
        if not row or not secrets.compare_digest(row["secret_hash"], hash_token(secret)) \
                or row["host"] != request_host(request):
            return Response(status_code=410)
        if row["tg_id"] is None:
            if row["used"]:                                   # cancelled on the phone ("not me" / a wrong code)
                return Response(status_code=410)
            return JSONResponse({"ok": False, "pending": True})
        if not self.db.use_login_code(code):
            return Response(status_code=410)
        user = self.db.get_user(row["tg_id"])
        if not user or (row["tg_id"] != self.cfg.owner_id and user["status"] != "approved"):
            return Response(status_code=404)
        self.db.audit(row["tg_id"], "login_browser", row["host"])
        return self._start_session(row["tg_id"], row["host"])

    async def sso(self, request: Request) -> Response:
        """One-time link from the launcher: log in on this host and go to its start page."""
        token = request.query_params.get("t", "")
        found = self.db.use_sso(hash_token(token), request_host(request)) if token else None
        tg_id, audit_by = found or (None, None)
        user = self.db.get_user(tg_id) if tg_id else None
        if not user or (not audit_by and tg_id != self.cfg.owner_id and user["status"] != "approved"):
            return Response(status_code=404)
        if audit_by:
            self.db.audit(audit_by, "support_mode_open", str(tg_id))
        resp = Response(status_code=302, headers={"location": "/", "cache-control": "no-store"})
        resp.headers.append("set-cookie", self._session_cookie(tg_id, request_host(request), audit_by))
        return resp

    async def logout(self, request: Request) -> Response:
        if not origin_ok(request):
            return Response(status_code=403)
        token = request.cookies.get(COOKIE)
        if token:
            self.db.delete_session(hash_token(token))
        resp = JSONResponse({"ok": True})
        resp.headers.append("set-cookie", f"{COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=None; Partitioned")
        return resp


def device_name(request: Request) -> str:
    """"Chrome · macOS" from the User-Agent, for the message the person confirms."""
    ua = request.headers.get("user-agent", "")
    browser = next((n for k, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("YaBrowser", "Yandex"), ("Firefox/", "Firefox"),
                                   ("Electron/", "App"), ("Chrome/", "Chrome"), ("Safari/", "Safari")) if k in ua), "Browser")
    system = next((n for k, n in (("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Mac OS X", "macOS"),
                                  ("Windows", "Windows"), ("Linux", "Linux")) if k in ua), "")
    country = request.headers.get("cf-ipcountry", "")
    return " · ".join(x for x in (browser, system, country if re.fullmatch(r"[A-Z]{2}", country) else "") if x)


def _cookie_from_scope(scope, name: str) -> str | None:
    for k, v in scope.get("headers", []):
        if k == b"cookie":
            for part in v.decode("latin-1").split(";"):
                key, _, val = part.strip().partition("=")
                if key == name:
                    return val
    return None


def strip_cookie(header_value: str, prefix: str = "__Host-yanos") -> str:
    """Remove YanOS cookies from a Cookie header before it is forwarded to a project."""
    parts = [p.strip() for p in header_value.split(";")]
    return "; ".join(p for p in parts if p and not p.startswith(prefix))
