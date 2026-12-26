"""The owner's private media library for Plex: the "Plex" folder of their YanOS Drive, kept in Telegram.

Plex Media Server (on the Pi, home network only) reads films and series from a normal folder. That folder is an rclone
mount (deploy/pi/plex/) of this source: http://127.0.0.1:<port>/_yanos/plexsrc/ lists the "Plex" folder of the owner's
Drive as directory pages and serves any byte range of a file straight from Telegram (tgstream.py: only the bytes asked
for). rclone keeps a small disk cache (5 GB) and reads ahead.

Reachable only from the Pi itself: no Cloudflare header, a loopback client, a loopback Host, and the bearer token derived
from the master key (cloudflared also connects from 127.0.0.1, so the address alone would not do). Only the owner's
files, only under "Plex/". Nobody else's Drive is ever listed.

While something really plays (reading goes past the first PLAYING bytes, which a Plex scan never does), the next file of
the same folder (the next episode) is read once through the mount in the background, so rclone has it ready.
"""
from __future__ import annotations

import asyncio
import hmac
import html
import json
import logging
import os
import re
import time
from pathlib import Path
from urllib.parse import quote, unquote

import httpx
from starlette.requests import Request
from starlette.responses import HTMLResponse, Response

from .security import derive_key
from .tgstream import TgStream

log = logging.getLogger("yanos.plexsrc")
ROOT = "Plex"                     # the Drive folder that feeds Plex
FOLDERS = ("Фильмы", "Сериалы")    # always there, even empty: the Plex libraries point at them
PREFIX = "/_yanos/plexsrc/"
MOUNT = Path(os.environ.get("YANOS_PLEX_MOUNT", "/srv/yanos-plex"))   # where rclone mounts this source (for prefetch)
PLAYING = 40 * 1024 * 1024        # reads past this point mean real playback, not a scan
PREFETCH = 300 * 1024 * 1024      # how much of the next episode is read ahead
PLEX_TOKEN = Path("/etc/yanos/plex/plex.token")       # written by install-plex.sh --tune (the server's own token)


def token(master: bytes) -> str:
    return derive_key(master, "plexsrc:v1").hex()


def local_only(request: Request) -> bool:
    host = (request.headers.get("host") or "").split(":")[0].lower()
    return (not request.headers.get("cf-connecting-ip") and request.client is not None
            and request.client.host in ("127.0.0.1", "::1") and host in ("127.0.0.1", "localhost", "::1", "[::1]"))


class PlexSource:
    def __init__(self, cfg, db, bot, stream: TgStream | None = None):
        self.cfg, self.db, self.bot = cfg, db, bot
        self.stream = stream or TgStream(bot)
        self._token = token(cfg.master_key)
        self._prefetched: dict[str, float] = {}

    # --- the library -------------------------------------------------------------------------------
    def _files(self) -> list[dict]:
        """The owner's Drive files under "Plex/" that can be read back from Telegram."""
        out = []
        for f in self.db.files(self.cfg.owner_id, "drive"):
            folder = (f.get("folder") or "").strip("/")
            if folder != ROOT and not folder.startswith(ROOT + "/"):
                continue
            if json.loads(f.get("meta") or "{}").get("tg_only"):         # over 20 MB from the bot: not readable back yet
                continue
            f = dict(f)
            f["_dir"] = folder[len(ROOT):].strip("/")
            f["_name"] = re.sub(r"[/\\\x00-\x1f]", "_", f["name"])
            out.append(f)
        return out

    def _lookup(self, rel: str):
        """A path inside the library: a file (its row), or a folder (its path, files, subfolders), or None."""
        rel = rel.strip("/")
        files = self._files()
        d, _, name = rel.rpartition("/")
        for f in files:
            if f["_dir"] == d and f["_name"] == name:
                return f
        here = [f for f in files if f["_dir"] == rel]
        subs = {f["_dir"][len(rel):].strip("/").split("/")[0] for f in files
                if f["_dir"] != rel and (not rel or f["_dir"].startswith(rel + "/"))}
        if not rel:
            subs |= set(FOLDERS)
        if here or subs or not rel or rel in FOLDERS:
            return rel, here, subs
        return None

    # --- ASGI ----------------------------------------------------------------------------------------
    async def __call__(self, scope, receive, send) -> None:
        request = Request(scope, receive)
        ok = local_only(request) and hmac.compare_digest(request.headers.get("authorization", ""), f"Bearer {self._token}")
        if not ok or request.method not in ("GET", "HEAD"):
            return await Response(status_code=404)(scope, receive, send)
        rel = unquote(request.url.path[len(PREFIX):])
        if ".." in rel.split("/"):
            return await Response(status_code=404)(scope, receive, send)
        found = await asyncio.to_thread(self._lookup, rel)
        if found is None:
            resp = Response(status_code=404)
        elif isinstance(found, dict):
            if request.method == "GET" and PLAYING <= self._read_start(request) < int(found.get("size") or 0):
                self._maybe_prefetch(found)
            resp = await self.stream.response(request, found, {"cache-control": "no-store"})
        else:
            resp = self._listing(*found)
        await resp(scope, receive, send)

    @staticmethod
    def _read_start(request: Request) -> int:
        m = re.fullmatch(r"bytes=(\d+)-\d*", (request.headers.get("range") or "").strip())
        return int(m.group(1)) if m else 0

    def _listing(self, rel: str, files: list[dict], subs: set[str]) -> Response:
        """A directory page as rclone's http backend reads it: one link per entry, folders end with "/"."""
        rows = [f'<a href="{quote(s)}/">{html.escape(s)}/</a>' for s in sorted(subs)]
        rows += [f'<a href="{quote(f["_name"])}">{html.escape(f["_name"])}</a> {f.get("size", 0)}' for f in sorted(files, key=lambda x: x["_name"])]
        return HTMLResponse(f"<!doctype html><title>/{html.escape(rel)}</title><pre>\n" + "\n".join(rows) + "\n</pre>")

    async def refresh(self) -> None:
        """Ask the Plex server on this Pi to look at its libraries again (a new film or episode shows up at once)."""
        try:
            tok = PLEX_TOKEN.read_text().strip()
        except OSError:
            return
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                await c.get("http://127.0.0.1:32400/library/sections/all/refresh", headers={"X-Plex-Token": tok})
        except httpx.HTTPError as e:
            log.info("plex refresh: %s", type(e).__name__)

    # --- the next episode ---------------------------------------------------------------------------------
    def _maybe_prefetch(self, f: dict) -> None:
        key = f["id"]
        if time.time() - self._prefetched.get(key, 0) < 6 * 3600:
            return
        self._prefetched[key] = time.time()
        siblings = sorted((x for x in self._files() if x["_dir"] == f["_dir"]), key=lambda x: natural(x["_name"]))
        names = [x["_name"] for x in siblings]
        if f["_name"] not in names or names.index(f["_name"]) + 1 >= len(names):
            return
        nxt = siblings[names.index(f["_name"]) + 1]
        path = MOUNT.joinpath(*[p for p in nxt["_dir"].split("/") if p], nxt["_name"])
        asyncio.get_running_loop().create_task(asyncio.to_thread(read_ahead, path, PREFETCH))


def natural(name: str) -> list:
    """"Episode 2" before "Episode 10"."""
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def read_ahead(path: Path, limit: int) -> None:
    """Read the start of a file through the rclone mount, slowly, so it lands in rclone's cache."""
    try:
        with open(path, "rb", buffering=0) as fh:
            done = 0
            while done < limit:
                b = fh.read(4 * 1024 * 1024)
                if not b:
                    break
                done += len(b)
                time.sleep(0.5)                                       # gentle with the SD card and the network
    except OSError as e:
        log.info("plex prefetch skipped: %s", type(e).__name__)
