"""The owner's browser inside YanOS: any site opens in a YanOS tab, and its downloads go to YanOS Drive (Telegram).

The page runs in the owner's own browser (Scramjet, a service-worker web proxy: web/browser/); the Pi only relays its
connections over Wisp (a WebSocket that carries TCP streams, served here), so there is no Chromium on the Pi. A file
the site sends as a download is not saved on the computer: the service worker hands its address and the site's cookies
to YanOS, and the Pi fetches it itself (same IP as the browsing, so one-time links work) and puts it into Drive in parts
of launcher.PART — never through the person's device, never onto the SD card.

Its own address, https://browse.<domain>/ (sites' scripts never share an origin with YanOS), and only the owner: the
launcher gives a 2-minute ticket (/api/browser/ticket), this address turns it into its own cookie. The relay refuses
every private, loopback and link-local address (the home network, the Pi itself, YanOS's internal pages).
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import ipaddress
import json
import logging
import mimetypes
import re
import secrets
import socket
import struct
import time
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

import httpx
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.websockets import WebSocket, WebSocketDisconnect

from .drivesave import save_stream
from .security import derive_key

log = logging.getLogger("yanos.browser")
WEB = Path(__file__).parent / "web" / "browser"
COOKIE = "__Host-yanos-browse"
TICKET_TTL = 120
SEAT_TTL = 12 * 3600
PART = 19 * 1024 * 1024           # = launcher.PART: one Telegram document of a Drive+ file
MAX_FILE = 4 * 1024 ** 3          # one download at most 4 GB (Drive+ parts)
MAX_STREAMS = 96                  # TCP streams one browser tab may hold at once
WISP_BUFFER = 128                 # packets a stream may send before it waits for CONTINUE
MIME = {".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm", ".map": "application/json"}


# --- addresses the relay never reaches ----------------------------------------------------------------
def public_ip(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    return a.is_global and not (a.is_private or a.is_loopback or a.is_link_local or a.is_multicast or a.is_reserved
                                or a.is_unspecified or a in ipaddress.ip_network("100.64.0.0/10"))


async def resolve_public(host: str, port: int) -> list[str]:
    """The public addresses of host, or [] if any of them is not public (no reaching home through a DNS trick)."""
    host = host.strip("[]")
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return []
    ips = list(dict.fromkeys(i[4][0] for i in infos))
    return ips if ips and all(public_ip(ip) for ip in ips) else []


def sign(key: bytes, data: dict) -> str:
    raw = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode()).decode().rstrip("=")
    return raw + "." + hmac.new(key, raw.encode(), hashlib.sha256).hexdigest()


def verify(key: bytes, token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    raw, sig = token.rsplit(".", 1)
    if not hmac.compare_digest(hmac.new(key, raw.encode(), hashlib.sha256).hexdigest(), sig):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    except ValueError:
        return None
    return data if isinstance(data, dict) and data.get("e", 0) > time.time() else None


class Browser:
    def __init__(self, cfg, db, bot, on_saved=None):
        self.cfg, self.db, self.bot, self.on_saved = cfg, db, bot, on_saved
        self.key = derive_key(cfg.master_key, "browse:v1")
        self.jobs: dict[str, dict] = {}
        self._tasks: set[asyncio.Task] = set()

    @property
    def host(self) -> str:
        return f"browse.{self.cfg.domain}"

    def ticket(self, uid: int, lang: str = "en") -> str:
        lang = lang if lang in ("en", "pl", "ru", "uk") else "en"
        return f"https://{self.host}/?t=" + sign(self.key, {"u": uid, "k": "ticket", "l": lang, "e": int(time.time()) + TICKET_TTL})

    def _owner(self, scope_or_request) -> bool:
        cookies = scope_or_request.cookies
        seat = verify(self.key, cookies.get(COOKIE))
        return bool(seat and seat.get("k") == "seat" and seat.get("u") == self.cfg.owner_id)

    def _api_token(self, request: Request) -> str:
        return hmac.new(self.key, ("api:" + (request.cookies.get(COOKIE) or "")).encode(), hashlib.sha256).hexdigest()[:32]

    def _headers(self) -> dict:
        return {"content-security-policy": f"frame-ancestors https://{self.cfg.launcher}", "x-content-type-options": "nosniff",
                "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "cache-control": "no-cache"}

    # --- ASGI ----------------------------------------------------------------------------------------
    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "websocket":
            ws = WebSocket(scope, receive, send)
            if scope.get("path", "").rstrip("/") != "/wisp" or not self._owner(ws):
                return await ws.close(code=4403)
            return await self.wisp(ws)
        request = Request(scope, receive)
        path = request.url.path
        ticket = verify(self.key, request.query_params.get("t"))
        if path == "/" and ticket and ticket.get("k") == "ticket" and ticket.get("u") == self.cfg.owner_id:
            r = RedirectResponse("/", status_code=302, headers=self._headers())
            r.set_cookie(COOKIE, sign(self.key, {"u": ticket["u"], "k": "seat", "l": ticket.get("l", "en"), "e": int(time.time()) + SEAT_TTL}),
                         max_age=SEAT_TTL, httponly=True, secure=True, samesite="lax", path="/")
            return await r(scope, receive, send)
        if not self._owner(request):
            return await HTMLResponse(f'<!doctype html><meta charset="utf-8"><p style="font:15px system-ui;text-align:center;margin-top:40vh">'
                                      f'Open the browser from <a href="https://{self.cfg.launcher}/" target="_top">YanOS</a>.</p>',
                                      status_code=403, headers=self._headers())(scope, receive, send)
        if path.startswith("/api/"):
            resp = await self.api(request, path[5:])
        else:
            resp = self.static(request, path)
        await resp(scope, receive, send)

    def static(self, request: Request, path: str) -> Response:
        if path in ("/", "/index.html") or path.startswith("/scramjet/"):
            # the browser's own page (also for an address of the proxy opened before its service worker was ready)
            lang = (verify(self.key, request.cookies.get(COOKIE)) or {}).get("l", "en")
            html = (WEB / "index.html").read_text(encoding="utf-8").replace("__API_TOKEN__", self._api_token(request)).replace("__LANG__", lang)
            return HTMLResponse(html, headers=self._headers())
        rel = Path(unquote(path).lstrip("/"))
        if ".." in rel.parts:
            return Response(status_code=404)
        p = (WEB / rel).resolve()
        if WEB.resolve() not in p.parents or not p.is_file():
            return Response(status_code=404)
        hdrs = self._headers()
        if p.name == "sw.js":
            hdrs["service-worker-allowed"] = "/"
        mime = MIME.get(p.suffix) or mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if "vendor" in rel.parts:
            hdrs["cache-control"] = "public, max-age=86400"
        return FileResponse(p, media_type=mime, headers=hdrs)

    # --- the page's own API (owner's seat + the token written into the page) ----------------------------
    async def api(self, request: Request, route: str) -> Response:
        if not hmac.compare_digest(request.headers.get("x-yanos-browser", ""), self._api_token(request)):
            return JSONResponse({"error": "forbidden"}, status_code=403)
        if route == "folders" and request.method == "GET":
            return JSONResponse({"folders": self.folders()})
        if route == "jobs" and request.method == "GET":
            return JSONResponse({"jobs": sorted(self.jobs.values(), key=lambda j: -j["at"])[:30]})
        if route == "torrents" and request.method == "GET":
            t = getattr(self, "torrents", None)
            return JSONResponse({"enabled": bool(t and t.enabled), "torrents": list(reversed(t.jobs())) if t else []})
        if route == "torrent" and request.method == "POST":
            return await self.add_torrent(request)
        if route == "torrent/cancel" and request.method == "POST":
            try:
                hid = str((await request.json()).get("hash") or "")
            except ValueError:
                return JSONResponse({"error": "bad_request"}, status_code=400)
            if not re.fullmatch(r"[0-9a-f]{40}", hid):
                return JSONResponse({"error": "bad_request"}, status_code=400)
            await self.torrents.cancel(hid)
            return JSONResponse({"ok": True})
        if route == "save" and request.method == "POST":
            try:
                b = await request.json()
            except ValueError:
                return JSONResponse({"error": "bad_request"}, status_code=400)
            url = str(b.get("url") or "")
            if not re.match(r"^https?://", url):
                return JSONResponse({"error": "bad_url"}, status_code=400)
            job = self.start(url, str(b.get("name") or ""), str(b.get("folder") or ""), str(b.get("cookie") or "")[:16000],
                             str(b.get("referer") or "")[:2000], str(request.headers.get("user-agent") or "")[:400])
            return JSONResponse({"job": job})
        return JSONResponse({"error": "not_found"}, status_code=404)

    async def add_torrent(self, request: Request) -> Response:
        """A magnet link, a .torrent from a site (the Pi fetches it, with the site's cookies) or a .torrent file."""
        t = getattr(self, "torrents", None)
        if not t or not t.enabled:
            return JSONResponse({"error": "torrents_not_installed"}, status_code=409)
        try:
            b = await request.json()
        except ValueError:
            return JSONResponse({"error": "bad_request"}, status_code=400)
        folder = str(b.get("folder") or "")
        try:
            if b.get("magnet"):
                job = await t.add(folder, magnet=str(b["magnet"])[:8000])
            elif b.get("file"):
                data = base64.b64decode(str(b["file"]))[:4 * 1024 * 1024]
                job = await t.add(folder, metainfo=data)
            elif b.get("url"):
                job = await t.add(folder, metainfo=await self.fetch_small(str(b["url"]), str(b.get("cookie") or "")[:16000],
                                                                            str(b.get("referer") or "")[:2000], str(request.headers.get("user-agent") or "")[:400]))
            else:
                return JSONResponse({"error": "bad_request"}, status_code=400)
        except (ValueError, httpx.HTTPError) as e:
            return JSONResponse({"error": str(e)[:120] or "failed"}, status_code=400)
        return JSONResponse({"torrent": job})

    async def fetch_small(self, url: str, cookie: str, referer: str, ua: str, limit: int = 4 * 1024 * 1024) -> bytes:
        """A small file from a site (a .torrent), with the same checks as downloads: public addresses only."""
        headers = {"user-agent": ua or "Mozilla/5.0", **({"cookie": cookie} if cookie else {}), **({"referer": referer} if referer else {})}
        async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=15), follow_redirects=False) as c:
            for _ in range(10):
                u = urlsplit(url)
                if u.scheme not in ("http", "https") or not await resolve_public(u.hostname or "", u.port or (443 if u.scheme == "https" else 80)):
                    raise ValueError("blocked_address")
                r = await c.get(url, headers=headers)
                if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                    url = urljoin(url, r.headers["location"])
                    continue
                if r.status_code != 200 or len(r.content) > limit:
                    raise ValueError(f"http_{r.status_code}" if r.status_code != 200 else "too_large")
                return r.content
        raise ValueError("too_many_redirects")

    def folders(self) -> list[str]:
        seen = {"Plex/Фильмы", "Plex/Сериалы", "Загрузки"}
        for d in self.db.docs("drive", self.cfg.owner_id, "folders"):     # folders made in Drive, empty ones too
            try:
                seen.add(str(json.loads(d["data"]).get("path") or "").strip("/"))
            except ValueError:
                pass
        seen.discard("")
        for f in self.db.files(self.cfg.owner_id, "drive"):
            folder = (f.get("folder") or "").strip("/")
            while folder:
                seen.add(folder)
                folder = folder.rpartition("/")[0]
        return sorted(seen, key=str.lower)

    # --- downloads: the Pi fetches, Telegram keeps -------------------------------------------------------
    def start(self, url: str, name: str, folder: str, cookie: str, referer: str, ua: str) -> dict:
        name = re.sub(r"[\x00-\x1f/\\]", "_", name.strip())[:120] or re.sub(r"[\x00-\x1f/\\]", "_", unquote(urlsplit(url).path.rsplit("/", 1)[-1]))[:120] or "file"
        folder = "/".join(p for p in re.sub(r"[\x00-\x1f\\]", "_", folder).split("/") if p.strip() and p not in (".", ".."))[:200]
        jid = secrets.token_urlsafe(8)
        job = {"id": jid, "name": name, "folder": folder, "size": 0, "done": 0, "status": "running", "error": "", "at": time.time()}
        self.jobs[jid] = job
        while len(self.jobs) > 50:                                        # keep the list short
            self.jobs.pop(next(iter(self.jobs)))
        task = asyncio.get_running_loop().create_task(self._run(job, url, cookie, referer, ua))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return job

    async def _run(self, job: dict, url: str, cookie: str, referer: str, ua: str) -> None:
        headers = {"user-agent": ua or "Mozilla/5.0", "accept": "*/*"}
        if cookie:
            headers["cookie"] = cookie
        if referer:
            headers["referer"] = referer
        mime = "application/octet-stream"
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=20), follow_redirects=False) as c:
                for _ in range(10):                                       # redirects followed by hand: each hop checked
                    u = urlsplit(url)
                    if u.scheme not in ("http", "https") or not await resolve_public(u.hostname or "", u.port or (443 if u.scheme == "https" else 80)):
                        raise ValueError("blocked_address")
                    req = c.build_request("GET", url, headers=headers)
                    r = await c.send(req, stream=True)
                    if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        await r.aclose()
                        continue
                    break
                else:
                    raise ValueError("too_many_redirects")
                try:
                    if r.status_code != 200:
                        raise ValueError(f"http_{r.status_code}")
                    mime = (r.headers.get("content-type") or mime).split(";")[0].strip()[:100] or mime
                    cd = r.headers.get("content-disposition") or ""
                    m = re.search(r"filename\*=UTF-8''([^;]+)", cd, re.I) or re.search(r'filename="?([^";]+)"?', cd, re.I)
                    if m and not job["name"].count("."):
                        job["name"] = re.sub(r"[\x00-\x1f/\\]", "_", unquote(m.group(1)))[:120]
                    job["size"] = int(r.headers.get("content-length") or 0)
                    if job["size"] > MAX_FILE:
                        raise ValueError("too_large")

                    async def body():
                        async for chunk in r.aiter_bytes(1024 * 1024):
                            if job["done"] + len(chunk) > MAX_FILE:
                                raise ValueError("too_large")
                            yield chunk

                    def seen(n):
                        job["done"] = n
                    row = await save_stream(self.bot, self.db, self.cfg.owner_id, job["name"], job["folder"], body(), mime, seen, PART)
                finally:
                    await r.aclose()
            self.db.audit(self.cfg.owner_id, "browser_save", job["name"][:80], str(job["done"]))
            job["status"], job["size"] = "done", job["done"]
            if self.on_saved:
                await self.on_saved(row)
        except Exception as e:  # noqa: BLE001 — shown in the page's download list
            job["status"], job["error"] = "error", str(e)[:120] or type(e).__name__
            log.info("browser save failed: %s", type(e).__name__)

    # --- Wisp: TCP streams over one WebSocket (https://github.com/MercuryWorkshop/wisp-protocol, v1) --------
    async def wisp(self, ws: WebSocket) -> None:
        await ws.accept()
        lock = asyncio.Lock()
        streams: dict[int, dict] = {}

        async def send(kind: int, sid: int, payload: bytes = b"") -> None:
            async with lock:
                await ws.send_bytes(struct.pack("<BI", kind, sid) + payload)

        async def close(sid: int, reason: int) -> None:
            st = streams.pop(sid, None)
            if st:
                if st.get("task") and st["task"] is not asyncio.current_task():
                    st["task"].cancel()
                if st.get("writer"):
                    st["writer"].close()
            try:
                await send(0x04, sid, bytes([reason]))
            except Exception:  # noqa: BLE001
                pass

        async def pump(sid: int, reader: asyncio.StreamReader) -> None:
            try:
                while True:
                    data = await reader.read(64 * 1024)
                    if not data:
                        break
                    await send(0x02, sid, data)
                await close(sid, 0x02 if sid in streams else 0x01)
            except (OSError, asyncio.IncompleteReadError):
                await close(sid, 0x03)

        async def connect(sid: int, port: int, host: str) -> None:
            ips = await resolve_public(host, port)
            if not ips:
                return await close(sid, 0x48)                             # blocked: not a public address
            try:
                reader, writer = await asyncio.wait_for(asyncio.open_connection(ips[0], port), 15)
            except (OSError, asyncio.TimeoutError):
                return await close(sid, 0x42)
            st = streams.get(sid)
            if st is None:                                                # closed by the browser meanwhile
                writer.close()
                return
            st["writer"] = writer
            st["task"] = asyncio.get_running_loop().create_task(pump(sid, reader))
            for data in st.pop("queue"):
                writer.write(data)
            await writer.drain()

        await send(0x03, 0, struct.pack("<I", WISP_BUFFER))
        try:
            while True:
                pkt = await ws.receive_bytes()
                if len(pkt) < 5:
                    continue
                kind, sid = struct.unpack("<BI", pkt[:5])
                body = pkt[5:]
                if kind == 0x01 and len(body) >= 3:                        # CONNECT
                    stype, port = body[0], struct.unpack("<H", body[1:3])[0]
                    host = body[3:].decode("utf-8", "replace")
                    if stype != 0x01 or len(streams) >= MAX_STREAMS or sid in streams:
                        await close(sid, 0x41)
                        continue
                    streams[sid] = {"queue": [], "sent": 0}
                    asyncio.get_running_loop().create_task(connect(sid, port, host))
                elif kind == 0x02 and sid in streams:                      # DATA
                    st = streams[sid]
                    if st.get("writer"):
                        st["writer"].write(body)
                        await st["writer"].drain()
                    else:
                        st["queue"].append(body)
                    st["sent"] += 1
                    if st["sent"] >= WISP_BUFFER // 2:                     # room again for the browser
                        st["sent"] = 0
                        await send(0x03, sid, struct.pack("<I", WISP_BUFFER))
                elif kind == 0x04:                                         # CLOSE from the browser
                    st = streams.pop(sid, None)
                    if st:
                        if st.get("task"):
                            st["task"].cancel()
                        if st.get("writer"):
                            st["writer"].close()
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            for st in streams.values():
                if st.get("task"):
                    st["task"].cancel()
                if st.get("writer"):
                    st["writer"].close()
