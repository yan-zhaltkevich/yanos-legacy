"""Demo project: stdlib only. Shows who is logged in (from the signed X-YanOS-User header)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import html
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEY = bytes.fromhex(os.environ.get("YANOS_USER_KEY", "00"))
STARTED = time.time()


def verify_user(value: str | None, key: bytes = KEY, now: float | None = None) -> dict | None:
    """Same format as yanos_core.security.sign_user: base64url(json).hex(hmac_sha256)."""
    if not value or "." not in value:
        return None
    raw, sig = value.split(".", 1)
    if not hmac.compare_digest(hmac.new(key, raw.encode(), hashlib.sha256).hexdigest(), sig):
        return None
    try:
        body = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    except ValueError:
        return None
    return body if body.get("exp", 0) >= (now or time.time()) else None


PAGE = """<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hello YanOS</title><link rel="stylesheet" href="/_yanos/tg.css">
<script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/_yanos/tg.js"></script></head>
<body><div class="page"><div class="appbar"><div class="title">Hello YanOS</div></div>
<div class="profile"><div class="avatar big c3">👋</div><div><div class="pname">Привет, {name}!</div>
<div class="psub">роль: {role}</div></div></div>
<div class="section"><div class="section-title">Проект</div>
<div class="row"><div class="body"><div class="name">{uptime} с</div><div class="sub">Работает</div></div></div>
<div class="row"><div class="body"><div class="name">{pid}</div><div class="sub">PID</div></div></div></div>
</div></body></html>"""


class Handler(BaseHTTPRequestHandler):
    server_version = "hello"

    def do_GET(self):
        if self.path == "/health":
            return self.reply(200, b'{"ok":true}', "application/json")
        user = verify_user(self.headers.get("X-YanOS-User"))
        if not user:
            return self.reply(401, b"no YanOS user", "text/plain")
        body = PAGE.format(name=html.escape(user.get("name") or str(user["id"])), role=html.escape(user.get("role", "")),
                           uptime=int(time.time() - STARTED), pid=os.getpid())
        self.reply(200, body.encode(), "text/html; charset=utf-8")

    def reply(self, code: int, body: bytes, ctype: str):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print(f"{self.address_string()} {fmt % args}", flush=True)


if __name__ == "__main__":
    host, port = os.environ.get("HOST", "127.0.0.1"), int(os.environ.get("PORT", "7100"))
    print(f"hello listening on {host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
