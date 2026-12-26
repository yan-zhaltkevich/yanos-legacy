"""Any byte range of a file kept in Telegram, straight from Telegram (nothing is copied to the Pi's SD card).

A Drive file is one Telegram document (up to 20 MB) or, for Drive+ files, parts of launcher.PART bytes. Telegram's file
server answers HTTP Range requests, so a seek in a film fetches only the bytes it needs. Used by the Plex library
(plexsrc.py) and by Drive when a big video or song is played (launcher.file_content).
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from email.utils import formatdate

import httpx
from starlette.requests import Request
from starlette.responses import Response, StreamingResponse

log = logging.getLogger("yanos.tgstream")
PART = 19 * 1024 * 1024           # = launcher.PART (kept here too: launcher imports this module)
URL_TTL = 30 * 60                 # a Telegram file URL lives at least an hour; asked again after 30 minutes


class TgStream:
    def __init__(self, bot):
        self.bot = bot
        self._urls: dict[str, tuple[str, float]] = {}
        self._client: httpx.AsyncClient | None = None

    def client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(60, connect=15), follow_redirects=True)
        return self._client

    async def url(self, file_id: str) -> str:
        u = self._urls.get(file_id)
        if u and u[1] > time.time():
            return u[0]
        url = await self.bot.file_url(file_id)
        self._urls[file_id] = (url, time.time() + URL_TTL)
        return url

    @staticmethod
    def parts(f: dict) -> list[str]:
        meta = json.loads(f.get("meta") or "{}") if isinstance(f.get("meta"), str) else (f.get("meta") or {})
        return meta.get("parts") or [f["tg_file_id"]]

    async def chunks(self, parts: list[str], size: int, start: int, end: int):
        """Bytes start..end (inclusive) of the file, part by part, each with one Range request."""
        part_size = PART if len(parts) > 1 else max(size, 1)
        pos = start
        while pos <= end:
            n = pos // part_size
            a = pos - n * part_size
            b = min(end, (n + 1) * part_size - 1) - n * part_size
            for attempt in range(3):
                sent = 0
                try:
                    async with self.client().stream("GET", await self.url(parts[n]), headers={"range": f"bytes={a}-{b}"}) as r:
                        if r.status_code not in (200, 206):
                            raise httpx.HTTPStatusError("status", request=r.request, response=r)
                        skip = a if r.status_code == 200 else 0              # a server that ignored Range: skip ahead
                        async for chunk in r.aiter_bytes(256 * 1024):
                            if skip:
                                cut = min(skip, len(chunk))
                                chunk, skip = chunk[cut:], skip - cut
                            if sent + len(chunk) > b - a + 1:
                                chunk = chunk[:b - a + 1 - sent]
                            if chunk:
                                sent += len(chunk)
                                yield chunk
                            if sent >= b - a + 1:
                                break
                    break
                except (httpx.HTTPError, OSError) as e:
                    self._urls.pop(parts[n], None)
                    if sent or attempt == 2:                                   # half a range already went out: stop here
                        log.warning("telegram range %s…: %s", parts[n][:8], type(e).__name__)   # never the URL: it holds the token
                        raise
                    await asyncio.sleep(1 + attempt * 2)
            pos = n * part_size + b + 1

    async def response(self, request: Request, f: dict, headers: dict | None = None) -> Response:
        """A 200/206 answer for a Drive file row, Range requests included."""
        size = int(f.get("size") or 0)
        hdrs = {"accept-ranges": "bytes", "content-type": f.get("mime") or "application/octet-stream",
                "last-modified": formatdate(f.get("created_at") or time.time(), usegmt=True), **(headers or {})}
        start, end, status = 0, size - 1, 200
        rng = request.headers.get("range")
        if rng and size:
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
            if not m or (not m.group(1) and not m.group(2)):
                return Response(status_code=416, headers={"content-range": f"bytes */{size}"})
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:                                                         # the last N bytes
                start = max(0, size - int(m.group(2)))
            if start > end or start >= size:
                return Response(status_code=416, headers={"content-range": f"bytes */{size}"})
            status = 206
            hdrs["content-range"] = f"bytes {start}-{end}/{size}"
        hdrs["content-length"] = str(end - start + 1 if size else 0)
        if request.method == "HEAD" or not size:
            return Response(status_code=status, headers=hdrs)
        return StreamingResponse(self.chunks(self.parts(f), size, start, end), status_code=status, headers=hdrs)
