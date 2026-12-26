"""Calendar subscription feed (RFC 5545): a secret per-user URL that Google / Apple / Outlook can subscribe to."""
from __future__ import annotations

import datetime as dt
import json


def _esc(text: str) -> str:
    return str(text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _fold(line: str) -> str:
    """Lines longer than 75 octets are folded (continuation lines start with a space)."""
    out, cur = [], ""
    for ch in line:
        if len((cur + ch).encode()) > 74:
            out.append(cur)
            cur = " " + ch
        else:
            cur += ch
    out.append(cur)
    return "\r\n".join(out)


def build(events: list[dict], name: str = "YanOS") -> str:
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//YanOS//Calendar//EN", "CALSCALE:GREGORIAN",
             f"X-WR-CALNAME:{_esc(name)}", "X-PUBLISHED-TTL:PT1H", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"]
    for row in events:
        try:
            e = json.loads(row["data"])
            day = dt.date.fromisoformat(e["date"])
        except (KeyError, ValueError, TypeError):
            continue
        lines += ["BEGIN:VEVENT", f"UID:{row['id']}@yanos", f"DTSTAMP:{now}", _fold(f"SUMMARY:{_esc(e.get('title'))}")]
        t = (e.get("time") or "").strip()
        if t and len(t) >= 4:
            hh, mm = t[:5].split(":")
            lines.append(f"DTSTART:{day:%Y%m%d}T{int(hh):02d}{int(mm):02d}00")
            end = (e.get("end") or "").strip()
            if end:
                eh, em = end[:5].split(":")
                lines.append(f"DTEND:{day:%Y%m%d}T{int(eh):02d}{int(em):02d}00")
        else:
            lines += [f"DTSTART;VALUE=DATE:{day:%Y%m%d}", f"DTEND;VALUE=DATE:{day + dt.timedelta(days=1):%Y%m%d}"]
        rule = {"daily": "FREQ=DAILY", "weekdays": "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "weekly": "FREQ=WEEKLY",
                "monthly": "FREQ=MONTHLY", "yearly": "FREQ=YEARLY"}.get(e.get("repeat") or "")
        if rule:
            until = (e.get("until") or "").replace("-", "")
            lines.append(f"RRULE:{rule}" + (f";UNTIL={until}" if len(until) == 8 and until.isdigit() else ""))
        if e.get("location"):
            lines.append(_fold(f"LOCATION:{_esc(e['location'])}"))
        if e.get("notes"):
            lines.append(_fold(f"DESCRIPTION:{_esc(e['notes'])}"))
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
