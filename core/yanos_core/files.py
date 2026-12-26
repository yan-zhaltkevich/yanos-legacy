"""Rows for files kept in Telegram (the user's own chat with the bot holds the actual bytes)."""
from __future__ import annotations

import json
import secrets
import time


def file_view(f: dict) -> dict:
    return {"id": f["id"], "name": f["name"], "size": f.get("size", 0), "mime": f.get("mime", ""),
            "folder": f.get("folder", ""), "kind": f["kind"], "meta": json.loads(f.get("meta") or "{}"),
            "created_at": f.get("created_at") or int(time.time())}


def file_row_from_message(msg: dict, uid: int, kind: str, name: str, mime: str, folder: str, stored: bool = False) -> dict | None:
    obj = msg.get("audio") or msg.get("document") or msg.get("video") or msg.get("voice")
    if not obj and msg.get("photo"):
        obj = msg["photo"][-1]
    if not obj:
        return None
    meta = {k: obj[k] for k in ("duration", "title", "performer") if obj.get(k)}
    thumb = obj.get("thumbnail") or obj.get("thumb")
    if msg.get("photo"):                           # a small size of the photo itself is the preview
        sizes = msg["photo"]
        thumb = next((p for p in sizes if p.get("width", 0) >= 320), sizes[-1])
    if thumb:
        meta["thumb"] = thumb["file_id"]           # album art / document or video preview from Telegram
    if stored:
        meta["s"] = 1                              # the message lives in the owner's storage channel
    return {"id": secrets.token_urlsafe(9), "owner": uid, "kind": kind, "name": obj.get("file_name") or name,
            "size": obj.get("file_size", 0), "mime": obj.get("mime_type") or mime, "folder": folder[:200],
            "tg_file_id": obj["file_id"], "tg_unique_id": obj.get("file_unique_id", ""),
            "meta": json.dumps(meta, ensure_ascii=False)}


def file_row_from_incoming(msg: dict, uid: int) -> dict | None:
    """A file the user sent to the bot directly (audio -> music, anything else -> drive)."""
    kind = "music" if msg.get("audio") else "drive"
    name = (msg.get("audio") or msg.get("document") or msg.get("video") or {}).get("file_name") or \
        ("photo.jpg" if msg.get("photo") else "file")
    return file_row_from_message(msg, uid, kind, name, "", "")
