"""Reverse proxy to project processes (HTTP streaming + WebSocket) and static file serving."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path

import httpx
import websockets
from starlette.background import BackgroundTask
from starlette.requests import Request
from starlette.responses import FileResponse, Response, StreamingResponse
from starlette.websockets import WebSocket, WebSocketDisconnect

from .auth import strip_cookie
from .projects import Project
from .security import USER_HEADER

log = logging.getLogger("yanos.proxy")

HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers",
       "transfer-encoding", "upgrade", "host"}
DROP_IN = HOP | {USER_HEADER.lower(), "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "cf-access-jwt-assertion"}
DROP_OUT = HOP | {"server"}


def forward_headers(headers, user_header: str | None, host: str, ip: str) -> list[tuple[str, str]]:
    out = []
    for k, v in headers.items():
        lk = k.lower()
        if lk in DROP_IN or lk.startswith("x-yanos-"):
            continue
        if lk == "cookie":
            v = strip_cookie(v)
            if not v:
                continue
        out.append((k, v))
    out += ([("x-forwarded-for", ip)] if ip else []) + [("x-forwarded-proto", "https"), ("x-forwarded-host", host)]
    if user_header:
        out.append((USER_HEADER, user_header))
    return out


class Proxy:
    def __init__(self):
        self.client = httpx.AsyncClient(timeout=httpx.Timeout(connect=5, read=300, write=60, pool=10),
                                        follow_redirects=False)

    async def http(self, request: Request, p: Project, user_header: str | None, ip: str, host: str) -> Response:
        url = httpx.URL(f"http://127.0.0.1:{p.port}{request.url.path}", query=request.url.query.encode())
        req = self.client.build_request(request.method, url, headers=forward_headers(request.headers, user_header, host, ip),
                                        content=request.stream())
        try:
            upstream = await self.client.send(req, stream=True)
        except httpx.HTTPError as e:
            log.info("%s unreachable: %s", p.name, type(e).__name__)
            return Response("Проект не отвечает", status_code=502, media_type="text/plain; charset=utf-8")
        headers = [(k, v) for k, v in upstream.headers.multi_items()
                   if k.lower() not in DROP_OUT and not (k.lower() == "set-cookie" and v.lstrip().startswith("__Host-yanos"))]
        resp = StreamingResponse(upstream.aiter_raw(), status_code=upstream.status_code,
                                 background=BackgroundTask(upstream.aclose))
        resp.raw_headers = [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in headers]
        return resp

    async def websocket(self, ws: WebSocket, p: Project, user_header: str | None, ip: str, host: str) -> None:
        path = ws.url.path + (f"?{ws.url.query}" if ws.url.query else "")
        headers = [(k, v) for k, v in forward_headers(ws.headers, user_header, host, ip)
                   if k.lower() not in ("sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions",
                                        "sec-websocket-protocol", "origin")]
        subprotocols = [s.strip() for s in ws.headers.get("sec-websocket-protocol", "").split(",") if s.strip()]
        try:
            upstream = await websockets.connect(f"ws://127.0.0.1:{p.port}{path}", additional_headers=headers,
                                                subprotocols=subprotocols or None, open_timeout=5,
                                                origin=ws.headers.get("origin"), max_size=16 * 2**20)
        except Exception as e:
            log.info("%s ws unreachable: %s", p.name, type(e).__name__)
            await ws.close(code=1011)
            return
        await ws.accept(subprotocol=upstream.subprotocol)

        async def client_to_upstream():
            try:
                while True:
                    msg = await ws.receive()
                    if msg["type"] == "websocket.disconnect":
                        break
                    if msg.get("text") is not None:
                        await upstream.send(msg["text"])
                    elif msg.get("bytes") is not None:
                        await upstream.send(msg["bytes"])
            except (WebSocketDisconnect, websockets.ConnectionClosed):
                pass

        async def upstream_to_client():
            try:
                async for data in upstream:
                    if isinstance(data, str):
                        await ws.send_text(data)
                    else:
                        await ws.send_bytes(data)
            except (websockets.ConnectionClosed, RuntimeError):
                pass

        tasks = [asyncio.create_task(client_to_upstream()), asyncio.create_task(upstream_to_client())]
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in tasks:
            t.cancel()
        await upstream.close()
        try:
            await ws.close()
        except RuntimeError:
            pass

    async def close(self) -> None:
        await self.client.aclose()


def static_file(root: Path, p: Project, url_path: str) -> Response:
    base = (root / p.name / p.static_dir).resolve()
    target = (base / url_path.lstrip("/")).resolve()
    if base not in target.parents and target != base:
        return Response(status_code=404)
    if target.is_dir():
        target = target / "index.html"
    if not target.is_file():
        fallback = base / "index.html"  # single-page apps / games
        if "." in Path(url_path).name or not fallback.is_file():
            return Response(status_code=404)
        target = fallback
    return FileResponse(target, headers={"cache-control": "no-cache"})
