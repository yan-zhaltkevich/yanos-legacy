"""Job search, stage 1: vacancies from the open hh.ru API.

The Pi asks api.hh.ru (no key needed, its own User-Agent as hh asks) and returns a short, uniform list; the page keeps
saved vacancies and the applications tracker in docs jobs/saved and jobs/applies. More sources (OLX, Pracuj via RSS)
plug in as more functions returning the same shape.
"""
from __future__ import annotations

import time

import httpx

HH = "https://api.hh.ru"
UA = "YanOS-Jobs/1.0 (personal job search)"
_cache: dict[str, tuple[float, dict]] = {}


def _salary(s: dict | None) -> str:
    if not s:
        return ""
    lo, hi, cur = s.get("from"), s.get("to"), s.get("currency") or ""
    if lo and hi:
        return f"{lo}–{hi} {cur}"
    return f"от {lo} {cur}" if lo else f"до {hi} {cur}" if hi else ""


def _item(v: dict) -> dict:
    return {"id": f"hh:{v.get('id')}", "source": "hh", "title": v.get("name", ""), "company": (v.get("employer") or {}).get("name", ""),
            "city": (v.get("area") or {}).get("name", ""), "salary": _salary(v.get("salary")), "url": v.get("alternate_url", ""),
            "remote": (v.get("schedule") or {}).get("id") == "remote", "published": v.get("published_at", ""),
            "snippet": " ".join(x for x in ((v.get("snippet") or {}).get("requirement") or "", (v.get("snippet") or {}).get("responsibility") or "") if x)
            .replace("<highlighttext>", "").replace("</highlighttext>", "")[:400]}


class TokenNeeded(Exception):
    """hh.ru no longer answers anonymous clients: an application token (dev.hh.ru) is needed."""


async def search_hh(text: str, area: str = "", remote: bool = False, page: int = 0, salary: int = 0, token: str = "") -> dict:
    params = {"text": text[:200], "page": max(0, min(page, 19)), "per_page": 30, "order_by": "publication_time"}
    if area:
        params["area"] = area
    if remote:
        params["schedule"] = "remote"
    if salary:
        params["salary"], params["only_with_salary"] = salary, "true"
    key = repr(sorted(params.items()))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < 600:          # the same search within 10 minutes: no new request to hh
        return hit[1]
    headers = {"User-Agent": UA, "HH-User-Agent": UA}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    async with httpx.AsyncClient(timeout=20, headers=headers) as c:
        r = await c.get(f"{HH}/vacancies", params=params)
        if r.status_code == 403:
            raise TokenNeeded()
        r.raise_for_status()
        d = r.json()
    out = {"items": [_item(v) for v in d.get("items") or []], "found": d.get("found", 0), "pages": d.get("pages", 0), "page": d.get("page", 0)}
    _cache[key] = (time.time(), out)
    if len(_cache) > 200:
        _cache.pop(next(iter(_cache)))
    return out
