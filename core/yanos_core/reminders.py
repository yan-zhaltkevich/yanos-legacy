"""Reminders from To-do tasks and Calendar events -> a bot message at remind_at (epoch seconds, set by the app)."""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import logging
import time

from . import i18n
from .fmt import esc

log = logging.getLogger("yanos.reminders")
SOURCES = (("todo", "tasks"), ("calendar", "events"))
STALE = 24 * 3600  # a reminder more than a day late is dropped silently (e.g. after downtime)


async def scan_once(db, bot, now: float | None = None) -> int:
    now = now or time.time()
    sent = 0
    for app, coll in SOURCES:
        for row in db.all_docs(app, coll):
            try:
                data = json.loads(row["data"])
            except ValueError:
                continue
            at = data.get("remind_at")
            if not isinstance(at, (int, float)) or data.get("done") or at > now or already_sent(data, at):
                continue
            data["reminded"], data["reminded_for"] = True, at
            nxt = next_time(at, data.get("repeat")) if app == "calendar" else None
            if nxt:   # repeating event: arm the reminder for the next occurrence
                if not data.get("until") or dt.date.fromtimestamp(nxt).isoformat() <= data["until"]:
                    data["remind_at"] = nxt
            db.put_doc(app, row["owner"], coll, row["id"], json.dumps(data, ensure_ascii=False))
            if now - at > STALE:
                continue
            user = db.get_user(row["owner"])
            if not user or (user["status"] != "approved" and row["owner"] != bot.cfg.owner_id):
                continue
            lang = i18n.user_lang(user)
            await bot.notify_user(row["owner"], i18n.t(f"bot.reminder_{app}", lang, title=esc(data.get("title", ""))),
                             title=data.get("title", "YanOS")[:80], url=f"/#/a/{app}", reply_markup=bot.open_button(lang))
            sent += 1
    return sent


def already_sent(data: dict, at: float) -> bool:
    """A changed remind_at (edited task / next occurrence) is sent again; old documents only carry reminded=True."""
    if "reminded_for" in data:
        return data["reminded_for"] == at
    return bool(data.get("reminded"))


def next_time(at: float, repeat: str | None) -> int | None:
    if not repeat:
        return None
    t = dt.datetime.fromtimestamp(at)
    if repeat == "daily":
        t += dt.timedelta(days=1)
    elif repeat == "weekdays":
        t += dt.timedelta(days=1)
        while t.weekday() >= 5:
            t += dt.timedelta(days=1)
    elif repeat == "weekly":
        t += dt.timedelta(days=7)
    elif repeat in ("monthly", "yearly"):
        y, m = (t.year + 1, t.month) if repeat == "yearly" else (t.year + t.month // 12, t.month % 12 + 1)
        for day in (t.day, 30, 29, 28):
            try:
                t = t.replace(year=y, month=m, day=day)
                break
            except ValueError:
                continue
    else:
        return None
    return int(t.timestamp())


async def run(db, bot) -> None:
    while True:
        try:
            if bot.enabled:
                await scan_once(db, bot)
        except Exception:
            log.exception("reminder scan failed")
        await asyncio.sleep(60)
