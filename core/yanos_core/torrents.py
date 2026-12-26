"""The owner's torrents: Transmission on the Pi downloads, YanOS puts the files into Drive (Telegram) and frees the disk.

Transmission (deploy/pi/torrent/) listens only on 127.0.0.1 with a password from the core's environment
(TORRENT_RPC_USER / TORRENT_RPC_PASSWORD). A torrent is added paused; once its file list is known YanOS checks the size
(MAX_TORRENT, and the free space on the SD card) and starts it. Transmission keeps one download at a time and never
seeds (ratio 0); its writes are throttled by systemd so YanOS stays quick. A finished torrent's files go into the chosen
Drive folder (a season's sub-folders kept), then the torrent and its data are removed; into "Plex/…" Plex refreshes.
The list of torrents lives in the database (kv "torrents"), so a restart of the core picks up where it was.
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
import shutil
import time
from pathlib import Path

import httpx

from .drivesave import clean_folder, save_stream

log = logging.getLogger("yanos.torrents")
RPC = os.environ.get("TORRENT_RPC_URL", "http://127.0.0.1:9091/transmission/rpc")
DATA = Path(os.environ.get("TORRENT_DATA", "/var/lib/yanos-torrent"))
MAX_TORRENT = 8 * 1024 ** 3        # one torrent at most 8 GB: it has to fit on the SD card before it goes to Telegram
KEEP_FREE = 3 * 1024 ** 3          # what stays free on the card for YanOS and everything else
SKIP = re.compile(r"\.(nfo|url|txt|md|lnk|db)$|(^|/)(sample|\.)[^/]*$", re.I)
KV = "torrents"


class Torrents:
    def __init__(self, cfg, db, bot, on_saved=None):
        self.cfg, self.db, self.bot, self.on_saved = cfg, db, bot, on_saved
        self._sid = ""
        self._lock = asyncio.Lock()           # one upload to Telegram at a time
        self._busy: set[str] = set()

    @property
    def enabled(self) -> bool:
        return bool(os.environ.get("TORRENT_RPC_PASSWORD"))

    # --- the list (database) ---------------------------------------------------------------------------
    def jobs(self) -> list[dict]:
        try:
            return json.loads(self.db.kv_get(KV) or "[]")
        except ValueError:
            return []

    def _save(self, jobs: list[dict]) -> None:
        self.db.kv_set(KV, json.dumps(jobs[-40:], ensure_ascii=False))

    def _update(self, hid: str, **kw) -> None:
        jobs = self.jobs()
        for j in jobs:
            if j["hash"] == hid:
                j.update(kw)
        self._save(jobs)

    # --- Transmission RPC ----------------------------------------------------------------------------------
    async def rpc(self, method: str, **arguments) -> dict:
        auth = (os.environ.get("TORRENT_RPC_USER", "yanos"), os.environ.get("TORRENT_RPC_PASSWORD", ""))
        async with httpx.AsyncClient(timeout=30) as c:
            for _ in range(2):
                r = await c.post(RPC, json={"method": method, "arguments": arguments}, auth=auth,
                                 headers={"X-Transmission-Session-Id": self._sid})
                if r.status_code == 409:                       # Transmission's session handshake
                    self._sid = r.headers.get("X-Transmission-Session-Id", "")
                    continue
                r.raise_for_status()
                body = r.json()
                if body.get("result") != "success":
                    raise ValueError(str(body.get("result"))[:120])
                return body.get("arguments") or {}
        raise ValueError("transmission_session")

    async def add(self, folder: str, magnet: str = "", metainfo: bytes = b"") -> dict:
        if not self.enabled:
            raise ValueError("torrents_not_installed")
        args = {"paused": True, "download-dir": str(DATA / "done")}
        if magnet:
            if not magnet.startswith("magnet:?"):
                raise ValueError("bad_magnet")
            args["filename"] = magnet
        elif metainfo:
            args["metainfo"] = base64.b64encode(metainfo).decode()
        else:
            raise ValueError("nothing_to_add")
        res = await self.rpc("torrent-add", **args)
        t = res.get("torrent-added") or res.get("torrent-duplicate") or {}
        hid = t.get("hashString")
        if not hid:
            raise ValueError("transmission")
        jobs = [j for j in self.jobs() if j["hash"] != hid]
        job = {"hash": hid, "name": t.get("name") or "torrent", "folder": clean_folder(folder), "status": "metadata",
               "size": 0, "done": 0, "uploaded": 0, "rate": 0, "error": "", "at": int(time.time())}
        jobs.append(job)
        self._save(jobs)
        return job

    async def cancel(self, hid: str) -> None:
        try:
            await self.rpc("torrent-remove", ids=[hid], **{"delete-local-data": True})
        except (httpx.HTTPError, ValueError):
            pass
        self._save([j for j in self.jobs() if j["hash"] != hid])

    # --- the loop (app lifespan): start, watch, put into Drive -------------------------------------------
    async def run(self) -> None:
        while True:
            try:
                if self.enabled and any(j["status"] in ("metadata", "downloading", "uploading") for j in self.jobs()):
                    await self.tick()
            except Exception as e:  # noqa: BLE001 — Transmission restarting etc.: try again soon
                log.info("torrents: %s", type(e).__name__)
            await asyncio.sleep(5)

    async def tick(self) -> None:
        mine = {j["hash"]: j for j in self.jobs() if j["status"] in ("metadata", "downloading", "uploading")}
        if not mine:
            return
        res = await self.rpc("torrent-get", ids=list(mine), fields=["hashString", "name", "status", "percentDone", "rateDownload", "totalSize",
                                                                   "sizeWhenDone", "metadataPercentComplete", "error", "errorString", "files", "downloadDir"])
        seen = set()
        for t in res.get("torrents", []):
            hid, job = t["hashString"], mine.get(t["hashString"])
            if not job:
                continue
            seen.add(hid)
            if t.get("error"):
                self._update(hid, status="error", error=str(t.get("errorString") or "transmission")[:120])
                continue
            if job["status"] == "metadata" and t.get("metadataPercentComplete", 0) >= 1 and t.get("totalSize"):
                size = int(t["totalSize"])
                free = shutil.disk_usage(DATA if DATA.exists() else "/").free
                if size > MAX_TORRENT or size > free - KEEP_FREE:
                    await self.rpc("torrent-remove", ids=[hid], **{"delete-local-data": True})
                    self._update(hid, status="error", size=size, error="too_large")
                    continue
                await self.rpc("torrent-start", ids=[hid])
                self._update(hid, status="downloading", name=t.get("name") or job["name"], size=size)
            elif job["status"] == "downloading":
                done = int(t.get("percentDone", 0) * (t.get("sizeWhenDone") or t.get("totalSize") or 0))
                if t.get("percentDone", 0) >= 1:
                    await self.rpc("torrent-stop", ids=[hid])                 # no seeding: the disk is needed back
                    self._update(hid, status="uploading", done=done, rate=0)
                    self._start_upload(hid, t)
                else:
                    self._update(hid, done=done, rate=int(t.get("rateDownload") or 0))
            elif job["status"] == "uploading" and hid not in self._busy:     # after a restart of the core
                self._start_upload(hid, t)
        for hid, job in mine.items():
            if hid not in seen and job["status"] != "uploading":
                self._update(hid, status="error", error="gone")

    def _start_upload(self, hid: str, t: dict) -> None:
        if hid in self._busy:
            return
        self._busy.add(hid)
        task = asyncio.get_running_loop().create_task(self._upload(hid, t))
        task.add_done_callback(lambda _: self._busy.discard(hid))

    async def _upload(self, hid: str, t: dict) -> None:
        async with self._lock:
            job = next((j for j in self.jobs() if j["hash"] == hid), None)
            if not job:
                return
            base = Path(t.get("downloadDir") or DATA / "done")
            files = [f for f in t.get("files") or [] if not SKIP.search(f["name"]) and f.get("length")]
            single = len(t.get("files") or []) == 1
            sent, uploaded = 0, 0
            try:
                for f in files:
                    path = (base / f["name"]).resolve()
                    if base.resolve() not in path.parents or not path.is_file():
                        continue
                    rel = Path(f["name"])
                    parts = rel.parts if single else rel.parts[1:]          # a torrent's own top folder is not repeated
                    folder = "/".join([job["folder"], *parts[:-1]]).strip("/")
                    last = [0.0]

                    def progress(n, u=uploaded):          # into the database at most every 5 s (the SD card)
                        if time.monotonic() - last[0] > 5:
                            last[0] = time.monotonic()
                            self._update(hid, uploaded=u + n)
                    row = await save_stream(self.bot, self.db, self.cfg.owner_id, rel.name, folder, read_file(path),
                                            guess_mime(rel.name), progress)
                    uploaded += int(f["length"])
                    sent += 1
                    self.db.audit(self.cfg.owner_id, "torrent_file", rel.name[:80], str(f["length"]))
                    if self.on_saved:
                        await self.on_saved(row)
                await self.rpc("torrent-remove", ids=[hid], **{"delete-local-data": True})
                self._update(hid, status="done" if sent else "error", uploaded=uploaded, error="" if sent else "no_files")
            except Exception as e:  # noqa: BLE001
                self._update(hid, status="error", error=str(e)[:120] or type(e).__name__)
                log.info("torrent upload failed: %s", type(e).__name__)


async def read_file(path: Path, chunk: int = 1024 * 1024):
    with open(path, "rb") as fh:
        while True:
            b = await asyncio.to_thread(fh.read, chunk)
            if not b:
                break
            yield b


def guess_mime(name: str) -> str:
    import mimetypes
    return mimetypes.guess_type(name)[0] or ("video/x-matroska" if name.lower().endswith(".mkv") else "application/octet-stream")
