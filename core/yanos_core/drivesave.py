"""Put a stream of bytes into the owner's YanOS Drive: parts of PART bytes kept in Telegram (like Drive+), one Drive row.

Used by the browser (a download the Pi fetches) and by torrents (a finished file on the Pi). Nothing is written to the
SD card here: at most one part is held in memory while it goes up.
"""
from __future__ import annotations

import asyncio
import json
import re
import secrets
from typing import AsyncIterator, Callable

from .files import file_row_from_message

PART = 19 * 1024 * 1024           # = launcher.PART


def clean_name(name: str) -> str:
    return re.sub(r"[\x00-\x1f/\\]", "_", name.strip())[:120] or "file"


def clean_folder(folder: str) -> str:
    return "/".join(p for p in re.sub(r"[\x00-\x1f\\]", "_", folder or "").split("/") if p.strip() and p not in (".", ".."))[:200]


async def upload_part(bot, owner: int, data: bytes, name: str, n: int) -> str:
    for attempt in range(3):
        try:
            msg = await bot.upload(owner, "drive", f"{name}.{n + 1:03d}.part", data, "application/octet-stream")
            fid = (msg.get("document") or {}).get("file_id")
            if fid:
                return fid
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
        await asyncio.sleep(2 + attempt * 3)
    raise ValueError("telegram")


async def save_stream(bot, db, owner: int, name: str, folder: str, chunks: AsyncIterator[bytes], mime: str = "application/octet-stream",
                      progress: Callable[[int], None] | None = None, part: int = 0) -> dict:
    """Read chunks to the end; returns the new Drive row (already added)."""
    name, folder, part = clean_name(name), clean_folder(folder), part or PART
    parts, buf, total = [], bytearray(), 0
    async for chunk in chunks:
        buf += chunk
        total += len(chunk)
        if progress:
            progress(total)
        while len(buf) >= part:
            parts.append(await upload_part(bot, owner, bytes(buf[:part]), name, len(parts)))
            del buf[:part]
    if not parts and not buf:
        raise ValueError("empty")
    if parts:                                                     # a Drive+ file: parts
        if buf:
            parts.append(await upload_part(bot, owner, bytes(buf), name, len(parts)))
        row = {"id": secrets.token_urlsafe(9), "owner": owner, "kind": "drive", "name": name, "size": total, "mime": mime,
               "folder": folder, "tg_file_id": parts[0], "meta": json.dumps({"parts": parts, **({"s": 1} if bot.storage_chat else {})})}
    else:                                                         # small: one ordinary Drive file
        msg = await bot.upload(owner, "drive", name, bytes(buf), mime)
        row = file_row_from_message(msg, owner, "drive", name, mime, folder, stored=bool(bot.storage_chat))
        if not row:
            raise ValueError("telegram")
    db.add_file(row)
    return row
