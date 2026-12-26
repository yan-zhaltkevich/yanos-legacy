"""Small formatting helpers shared by the bot and the admin API."""
from __future__ import annotations

import html


def esc(text: object) -> str:
    return html.escape(str(text), quote=False)


def size(n: float | int | None) -> str:
    if not n:
        return "0 Б"
    for unit in ("Б", "КБ", "МБ", "ГБ", "ТБ"):
        if abs(n) < 1024 or unit == "ТБ":
            return f"{n:.0f} {unit}" if unit in ("Б", "КБ") else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} ТБ"


def duration(seconds: float) -> str:
    s = int(seconds)
    d, s = divmod(s, 86400)
    h, s = divmod(s, 3600)
    m, _ = divmod(s, 60)
    if d:
        return f"{d} д {h} ч"
    if h:
        return f"{h} ч {m} мин"
    return f"{m} мин"


STATE_RU = {"active": "работает", "inactive": "остановлен", "failed": "упал", "activating": "запускается",
            "deactivating": "останавливается", "reloading": "перезагружается", "unknown": "неизвестно"}


def state(active: str) -> str:
    return STATE_RU.get(active, active)


def dot(active: str) -> str:
    return {"active": "🟢", "failed": "🔴", "activating": "🟡", "deactivating": "🟡"}.get(active, "⚪")


def display_name(u: dict) -> str:
    name = " ".join(x for x in (u.get("first_name", ""), u.get("last_name", "")) if x).strip()
    return name or (("@" + u["username"]) if u.get("username") else str(u.get("tg_id") or u.get("id")))
