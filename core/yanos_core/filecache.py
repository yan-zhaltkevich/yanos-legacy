"""Local copies of files kept in Telegram, so music and previews start fast and seek properly (HTTP Range).

Telegram files are fetched once into <data_dir>/cache/files and served from disk; the least recently used ones are
removed when the cache grows over its limit. A file is downloaded by one request at a time (per-file lock), at most
four downloads run at once, and the size check runs in a thread at most every two minutes — a Gallery that asks for a
hundred previews never stops the rest of YanOS. Small previews of pictures are made here too (Pillow, in a thread).
"""
from __future__ import annotations

import asyncio
import os
import re
import time
from pathlib import Path
from typing import Awaitable, Callable

import httpx

LIMIT = 3 * 1024 ** 3   # 3 GB on the Pi's SD card


class FileCache:
    def __init__(self, root: Path, limit: int = LIMIT):
        self.root, self.limit = Path(root), limit
        self._locks: dict[str, asyncio.Lock] = {}
        self._net = asyncio.Semaphore(4)          # downloads from Telegram at once
        self._cpu = asyncio.Semaphore(1)          # previews made at once (the Pi has other work)
        self._pruned = 0.0

    def _path(self, key: str) -> Path:
        return self.root / re.sub(r"[^A-Za-z0-9_.-]", "_", key)[:120]

    def cached(self, key: str) -> Path | None:
        p = self._path(key)
        return p if p.exists() else None

    async def get(self, key: str, url: Callable[[], Awaitable[str]]) -> Path:
        p = self._path(key)
        if p.exists():
            os.utime(p)   # mark as recently used
            return p
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            if p.exists():
                return p
            self.root.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(p.suffix + f".part{os.getpid()}")
            try:
                async with self._net, httpx.AsyncClient(timeout=httpx.Timeout(120, connect=10)) as client:
                    async with client.stream("GET", await url()) as r:
                        r.raise_for_status()
                        with open(tmp, "wb") as f:
                            async for chunk in r.aiter_bytes(256 * 1024):
                                f.write(chunk)
                os.replace(tmp, p)
            finally:
                tmp.unlink(missing_ok=True)
                self._locks.pop(key, None)
        await self._prune_soon()
        return p

    async def _prune_soon(self) -> None:
        if time.monotonic() - self._pruned > 120:
            self._pruned = time.monotonic()
            await asyncio.to_thread(self.prune)

    async def thumb(self, key: str, src: Path, size: int = 360) -> Path | None:
        """A small JPEG preview of a picture (made once, kept with the other copies). None when it is not a picture."""
        p = self._path(f"tn{size}-{key}")
        if p.exists():
            return p
        async with self._cpu:
            if p.exists():
                return p
            return await asyncio.to_thread(_make_thumb, src, p, size)

    async def get_parts(self, key: str, urls: Callable[[], Awaitable[list[str]]]) -> Path:
        """A file kept in Telegram as several parts (Storage+): the parts are joined into one local copy."""
        p = self._path(key)
        if p.exists():
            os.utime(p)
            return p
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            if p.exists():
                return p
            self.root.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(p.suffix + f".part{os.getpid()}")
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(300, connect=10)) as client:
                    with open(tmp, "wb") as f:
                        for url in await urls():
                            async with client.stream("GET", url) as r:
                                r.raise_for_status()
                                async for chunk in r.aiter_bytes(256 * 1024):
                                    f.write(chunk)
                os.replace(tmp, p)
            finally:
                tmp.unlink(missing_ok=True)
                self._locks.pop(key, None)
        await self._prune_soon()
        return p

    def drop(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)
        for size in (360,):
            self._path(f"tn{size}-{key}").unlink(missing_ok=True)

    def prune(self) -> None:
        try:
            files = [(f.stat().st_mtime, f.stat().st_size, f) for f in self.root.iterdir() if f.is_file() and ".part" not in f.name]
        except OSError:
            return
        total = sum(s for _, s, _ in files)
        for _, size, f in sorted(files):
            if total <= self.limit:
                break
            f.unlink(missing_ok=True)
            total -= size

    def usage(self) -> int:
        try:
            return sum(f.stat().st_size for f in self.root.iterdir() if f.is_file())
        except OSError:
            return 0




def _make_thumb(src: Path, dst: Path, size: int) -> Path | None:
    try:
        from PIL import Image, ImageOps
        Image.MAX_IMAGE_PIXELS = 80_000_000                # a picture bomb is refused, not decoded
        with Image.open(src) as im:
            im.draft("RGB", (size * 2, size * 2))          # JPEG: decode at a fraction of the size, fast on the Pi
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((size, size))
            tmp = dst.with_suffix(".tmp")
            im.save(tmp, "JPEG", quality=78, optimize=True)
            os.replace(tmp, dst)
        return dst
    except Exception:  # noqa: BLE001 — not a picture Pillow knows (HEIC...), or a broken one
        return None
