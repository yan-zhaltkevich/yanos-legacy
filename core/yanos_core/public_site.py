"""The public site of YanOS at yanos.<domain>: the static files of site/ in the release, open to everyone, read-only.

What YanOS can do, with screenshots of a demo (tools/site/demo.py + shoot.py). No login, no cookies, no scripts but
its own; only files with known types under site/ are served. The page names its stylesheet and script with
?v=<their hash>, so they are kept for long and a new release still reaches everyone at once.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

from starlette.responses import FileResponse, HTMLResponse, Response

SITE = Path(__file__).resolve().parents[2] / "site"
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon",
         ".txt": "text/plain; charset=utf-8", ".xml": "application/xml"}
HEADERS = {
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
                               "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin",
}
_ASSET = re.compile(r'(href|src)="/([\w.-]+\.(?:css|js))"')
# the license and the third-party notices of the release itself, linked from the footer (not copied into site/)
ALIASES = {"/license.txt": SITE.parent / "LICENSE", "/third-party.txt": SITE.parent / "THIRD_PARTY_NOTICES.md"}


def find(path: str, root: Path = SITE) -> Path | None:
    rel = path.lstrip("/") or "index.html"
    if rel.endswith("/"):
        rel += "index.html"
    try:
        p = (root / rel).resolve()
        p.relative_to(root.resolve())
    except (ValueError, OSError):
        return None
    return p if p.is_file() and p.suffix in TYPES and not any(part.startswith(".") for part in p.parts) else None


def stamp(html: str, root: Path) -> str:
    """/site.css -> /site.css?v=<hash of the file>: a changed file is a new address."""
    def one(m):
        f = root / m.group(2)
        v = hashlib.sha256(f.read_bytes()).hexdigest()[:10] if f.is_file() else "0"
        return f'{m.group(1)}="/{m.group(2)}?v={v}"'
    return _ASSET.sub(one, html)


async def serve(scope, receive, send, root: Path = SITE) -> None:
    if scope["type"] != "http" or scope["method"] not in ("GET", "HEAD"):
        return await Response(status_code=405 if scope["type"] == "http" else 404)(scope, receive, send)
    path = scope.get("path", "/")
    alias = ALIASES.get(path) if root == SITE else None
    if alias and alias.is_file():
        return await FileResponse(alias, media_type="text/plain; charset=utf-8",
                                  headers={**HEADERS, "cache-control": "public, max-age=300"})(scope, receive, send)
    p = find(path, root)
    if p is None:
        return await Response("Not found", status_code=404, headers=HEADERS)(scope, receive, send)
    if p.suffix == ".html":
        resp = HTMLResponse(stamp(p.read_text(encoding="utf-8"), root), headers={**HEADERS, "cache-control": "no-cache"})
    else:
        versioned = b"v=" in scope.get("query_string", b"")
        cache = "public, max-age=31536000, immutable" if versioned else "public, max-age=300"
        resp = FileResponse(p, media_type=TYPES[p.suffix], headers={**HEADERS, "cache-control": cache})
    await resp(scope, receive, send)
