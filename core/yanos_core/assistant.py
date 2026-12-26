"""YanOS assistant: an AI agent with tools over the user's own YanOS data (tasks, calendar, notes, finance,
nutrition, workouts). Works with any provider in ai.py through a plain JSON protocol (no provider-specific tool APIs):

  the model answers ONLY with {"tool": "<name>", "args": {...}}  -> we run the tool and send back the result,
                          or with {"reply": "<text for the user>", "done": [<short list of what was changed>]}.

Every tool works only on the calling user's documents and only for apps the user may use. Max STEPS tool calls.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import inspect
import json
import re
import secrets
from typing import Callable

STEPS = 8

TOOLS = {
    "list_tasks": ("todo", "args: {filter: 'open'|'today'|'overdue'|'done', limit?: int}. Tasks with id, title, due (YYYY-MM-DD), priority (0 none, 1 high, 2 medium, 3 low), list, done."),
    "add_task": ("todo", "args: {title, due?: 'YYYY-MM-DD', time?: 'HH:MM', priority?: 0-3, notes?, subtasks?: [str]}. Creates a task."),
    "update_task": ("todo", "args: {id, title?, due?, priority?, notes?, done?: bool}. Changes a task."),
    "list_events": ("calendar", "args: {from: 'YYYY-MM-DD', to: 'YYYY-MM-DD'}. Calendar events (repeating ones expanded) with id, title, date, time, end, location."),
    "add_event": ("calendar", "args: {title, date: 'YYYY-MM-DD', time?: 'HH:MM', end?: 'HH:MM', location?, notes?, remind_minutes?: int, repeat?: ''|'daily'|'weekdays'|'weekly'|'monthly'|'yearly'}."),
    "search_notes": ("notes", "args: {query}. Note pages whose title or text contains the query (title + first 400 characters)."),
    "add_note": ("notes", "args: {title, body, notebook?: name}. Creates a note page (markup: # heading, - list, - [ ] checkbox, **bold**)."),
    "list_transactions": ("finance", "args: {month?: 'YYYY-MM'}. Income and expenses with amount, category, account, date, note, plus totals per category."),
    "add_transaction": ("finance", "args: {type: 'expense'|'income', amount: number, category: one of food, transport, home, bills, shopping, health, fun, travel, education, gifts, salary, freelance, other, note?, date?: 'YYYY-MM-DD'}."),
    "nutrition_day": ("calories", "args: {date?: 'YYYY-MM-DD'}. Meals of the day with kcal/protein/fat/carbs, daily totals and the goal."),
    "add_meal": ("calories", "args: {meal: 'breakfast'|'lunch'|'dinner'|'snack', items: [{name, grams?, kcal, protein?, fat?, carbs?}], date?}. Logs food; estimate values yourself when the user does not give them."),
    "list_workouts": ("sport", "args: {days?: int}. Workouts of the last days with type, minutes, kcal, notes."),
    "mail_list": ("mail", "args: {account?: e-mail (default: the first mailbox), folder?: 'INBOX'|'archive'|'junk'|'trash'|'sent'|folder name, unread?: bool, query?: str, limit?: int up to 40}. Letters with uid, from, from_email, subject, date, seen, flagged, plus the list of mailboxes."),
    "mail_read": ("mail", "args: {uid: int, account?, folder?}. The text of one letter (first 3000 characters) — it is not marked as read."),
    "mail_mark": ("mail", "args: {uids: [int], read: bool, account?, folder?}. Marks letters read or unread."),
    "mail_move": ("mail", "args: {uids: [int], to: 'archive'|'trash'|'junk'|'inbox'|folder name, account?, folder?}. Moves letters (to 'trash' = delete). Ask the user first before moving or deleting more than a few letters they did not name."),
    "add_workout": ("sport", "args: {type: 'run'|'walk'|'cycling'|'gym'|'swim'|'yoga'|'hiit'|'football'|'other', minutes: int, kcal?: int, distance_km?: number, notes?, date?}."),
}
EXPENSE = {"food", "transport", "home", "bills", "shopping", "health", "fun", "travel", "education", "gifts", "other"}
INCOME = {"salary", "freelance", "gifts", "other"}
MET = {"run": 9.8, "walk": 3.5, "cycling": 7.5, "gym": 6.0, "swim": 8.0, "yoga": 3.0, "hiit": 8.0, "football": 7.0, "other": 5.0}


class Tools:
    """Tool implementations bound to one user. `can(app)` says if the user may use an app."""

    def __init__(self, db, uid: int, can: Callable[[str], bool], today: dt.date, mailbox=None):
        self.db, self.uid, self.can, self.today, self.mailbox = db, uid, can, today, mailbox
        self.changed: list[str] = []

    # -- storage helpers --
    def _list(self, app: str, coll: str) -> list[dict]:
        return [{"id": r["id"], **json.loads(r["data"])} for r in self.db.docs(app, self.uid, coll)]

    def _put(self, app: str, coll: str, doc: dict, doc_id: str | None = None) -> str:
        doc_id = doc_id or secrets.token_urlsafe(9)
        data = {k: v for k, v in doc.items() if k != "id"}
        self.db.put_doc(app, self.uid, coll, doc_id, json.dumps(data, ensure_ascii=False))
        return doc_id

    def _date(self, v, default: dt.date | None = None) -> str:
        try:
            return dt.date.fromisoformat(str(v)[:10]).isoformat()
        except ValueError:
            return (default or self.today).isoformat()

    # -- tasks --
    def list_tasks(self, filter: str = "open", limit: int = 50) -> dict:
        d0 = self.today.isoformat()
        tasks = self._list("todo", "tasks")
        sel = {"done": lambda t: t.get("done"), "today": lambda t: not t.get("done") and t.get("due") and t["due"] <= d0,
               "overdue": lambda t: not t.get("done") and t.get("due") and t["due"] < d0}.get(filter, lambda t: not t.get("done"))
        lists = {x["id"]: x.get("name") for x in self._list("todo", "lists")}
        out = [{"id": t["id"], "title": t.get("title"), "due": t.get("due") or None, "priority": t.get("priority", 0),
                "list": lists.get(t.get("list")), "done": bool(t.get("done"))} for t in tasks if sel(t)]
        return {"tasks": sorted(out, key=lambda t: (t["due"] or "9999", -(t["priority"] or 0)))[: int(limit or 50)]}

    def add_task(self, title: str, due: str = "", time: str = "", priority: int = 0, notes: str = "", subtasks=None) -> dict:
        doc = {"title": str(title)[:300], "due": self._date(due) if due else "", "time": str(time or "")[:5], "priority": max(0, min(3, int(priority or 0))),
               "notes": str(notes or "")[:4000], "list": "", "done": False,
               "subtasks": [{"id": secrets.token_hex(4), "title": str(s)[:200], "done": False} for s in (subtasks or [])][:30]}
        i = self._put("todo", "tasks", doc)
        self.changed.append(f"task:{doc['title']}")
        return {"ok": True, "id": i}

    def update_task(self, id: str, **f) -> dict:
        row = self.db.doc("todo", self.uid, "tasks", str(id))
        if not row:
            return {"error": "no such task"}
        t = json.loads(row["data"])
        for k in ("title", "notes"):
            if k in f:
                t[k] = str(f[k])[:4000]
        if "due" in f:
            t["due"] = self._date(f["due"]) if f["due"] else ""
        if "priority" in f:
            t["priority"] = max(0, min(3, int(f["priority"] or 0)))
        if "done" in f:
            t["done"] = bool(f["done"])
            t["done_at"] = int(dt.datetime.now().timestamp()) if t["done"] else None
        self._put("todo", "tasks", t, str(id))
        self.changed.append(f"task:{t.get('title')}")
        return {"ok": True}

    # -- calendar --
    def _occurs(self, e: dict, day: dt.date) -> bool:
        try:
            start = dt.date.fromisoformat(e["date"])
        except (KeyError, ValueError):
            return False
        if start == day:
            return True
        rep = e.get("repeat")
        if not rep or start > day or (e.get("until") and day.isoformat() > e["until"]):
            return False
        return {"daily": True, "weekdays": day.weekday() < 5, "weekly": (day - start).days % 7 == 0,
                "monthly": start.day == day.day, "yearly": (start.day, start.month) == (day.day, day.month)}.get(rep, False)

    def list_events(self, **a) -> dict:
        start = dt.date.fromisoformat(self._date(a.get("from")))
        end = dt.date.fromisoformat(self._date(a.get("to"), start + dt.timedelta(days=7)))
        evs, out = self._list("calendar", "events"), []
        day = start
        while day <= end and len(out) < 200:
            for e in evs:
                if self._occurs(e, day):
                    out.append({"id": e["id"], "title": e.get("title"), "date": day.isoformat(), "time": e.get("time") or None,
                                "end": e.get("end") or None, "location": e.get("location") or None})
            day += dt.timedelta(days=1)
        return {"events": sorted(out, key=lambda e: (e["date"], e["time"] or ""))}

    def add_event(self, title: str, date: str, time: str = "", end: str = "", location: str = "", notes: str = "",
                  remind_minutes=None, repeat: str = "") -> dict:
        d = self._date(date)
        doc = {"title": str(title)[:200], "date": d, "time": str(time or "")[:5], "end": str(end or "")[:5], "location": str(location or "")[:200],
               "notes": str(notes or "")[:2000], "color": "", "repeat": repeat if repeat in ("daily", "weekdays", "weekly", "monthly", "yearly") else "",
               "remind": "" if remind_minutes is None else str(int(remind_minutes))}
        if remind_minutes is not None:
            at = dt.datetime.fromisoformat(f"{d}T{doc['time'] or '09:00'}")
            doc["remind_at"] = int(at.timestamp()) - int(remind_minutes) * 60
        i = self._put("calendar", "events", doc)
        self.changed.append(f"event:{doc['title']}")
        return {"ok": True, "id": i}

    # -- notes --
    def search_notes(self, query: str) -> dict:
        q = str(query).lower()
        pages = [p for p in self._list("notes", "pages") if q in (str(p.get("title", "")) + " " + str(p.get("body", ""))).lower()]
        return {"pages": [{"id": p["id"], "title": p.get("title"), "text": str(p.get("body", ""))[:400]} for p in pages[:15]]}

    def add_note(self, title: str, body: str, notebook: str = "") -> dict:
        books = self._list("notes", "notebooks")
        name = str(notebook or "Assistant")[:80]
        book = next((b for b in books if str(b.get("name", "")).lower() == name.lower()), None)
        book_id = book["id"] if book else self._put("notes", "notebooks", {"name": name, "color": len(books) % 7})
        i = self._put("notes", "pages", {"notebook": book_id, "title": str(title)[:200], "body": str(body)[:20000]})
        self.changed.append(f"note:{title}")
        return {"ok": True, "id": i, "notebook": name}

    # -- finance --
    def list_transactions(self, month: str = "") -> dict:
        month = month if re.fullmatch(r"\d{4}-\d{2}", str(month or "")) else self.today.isoformat()[:7]
        tx = [t for t in self._list("finance", "tx") if str(t.get("date", "")).startswith(month)]
        cats: dict[str, float] = {}
        for t in tx:
            if t.get("type") == "expense":
                cats[t.get("category", "other")] = cats.get(t.get("category", "other"), 0) + float(t.get("amount") or 0)
        settings = next((s for s in self._list("finance", "settings") if s["id"] == "main"), {})
        return {"month": month, "currency": settings.get("currency", "PLN"), "budget": settings.get("budget"),
                "expenses": round(sum(float(t.get("amount") or 0) for t in tx if t.get("type") == "expense"), 2),
                "income": round(sum(float(t.get("amount") or 0) for t in tx if t.get("type") == "income"), 2),
                "by_category": {k: round(v, 2) for k, v in sorted(cats.items(), key=lambda x: -x[1])},
                "items": [{"date": t.get("date"), "type": t.get("type"), "amount": t.get("amount"), "category": t.get("category"),
                           "note": t.get("note")} for t in sorted(tx, key=lambda t: t.get("date", ""), reverse=True)[:60]]}

    def add_transaction(self, type: str, amount, category: str = "other", note: str = "", date: str = "") -> dict:
        kind = "income" if type == "income" else "expense"
        cat = category if category in (INCOME if kind == "income" else EXPENSE) else "other"
        try:
            value = round(abs(float(amount)), 2)
        except (TypeError, ValueError):
            return {"error": "amount must be a number"}
        accounts = self._list("finance", "accounts")
        doc = {"type": kind, "amount": value, "category": cat, "note": str(note or "")[:200], "date": self._date(date),
               "account": accounts[0]["id"] if accounts else ""}
        self._put("finance", "tx", doc)
        self.changed.append(f"{kind}:{value}")
        return {"ok": True}

    # -- nutrition --
    def nutrition_day(self, date: str = "") -> dict:
        d = self._date(date)
        meals = [m for m in self._list("calories", "meals") if m.get("date") == d]
        items = [i for m in meals for i in (m.get("items") or [])]
        total = {k: round(sum(float(i.get(k) or 0) for i in items)) for k in ("kcal", "protein", "fat", "carbs")}
        goal = next((s for s in self._list("calories", "settings") if s["id"] == "goal"), {"kcal": 2000})
        return {"date": d, "total": total, "goal": {k: goal.get(k) for k in ("kcal", "protein", "fat", "carbs")},
                "meals": [{"meal": m.get("type", "snack"), "items": [{k: i.get(k) for k in ("name", "grams", "kcal")} for i in m.get("items") or []]} for m in meals]}

    def add_meal(self, items, meal: str = "snack", date: str = "") -> dict:
        clean = []
        for i in (items or [])[:20]:
            if isinstance(i, dict) and i.get("name"):
                clean.append({"name": str(i["name"])[:120], **{k: round(float(i.get(k) or 0), 1) for k in ("grams", "kcal", "protein", "fat", "carbs")}})
        if not clean:
            return {"error": "no items"}
        self._put("calories", "meals", {"date": self._date(date), "time": dt.datetime.now().strftime("%H:%M"),
                                        "type": meal if meal in ("breakfast", "lunch", "dinner", "snack") else "snack", "items": clean})
        self.changed.append("meal:" + ", ".join(i["name"] for i in clean))
        return {"ok": True}

    # -- sport --
    def list_workouts(self, days: int = 14) -> dict:
        since = (self.today - dt.timedelta(days=int(days or 14))).isoformat()
        w = [x for x in self._list("sport", "workouts") if str(x.get("date", "")) >= since]
        return {"workouts": [{k: x.get(k) for k in ("date", "type", "minutes", "kcal", "distance_km", "notes")} for x in sorted(w, key=lambda x: x.get("date", ""))]}

    def add_workout(self, type: str, minutes, kcal=None, distance_km=None, notes: str = "", date: str = "") -> dict:
        kind = type if type in MET else "other"
        mins = max(1, min(600, int(minutes or 30)))
        if not kcal:
            weights = sorted(self._list("calories", "weight"), key=lambda x: x["id"])
            kg = float(weights[-1].get("kg") or 75) if weights else 75.0
            kcal = MET[kind] * kg * mins / 60
        self._put("sport", "workouts", {"date": self._date(date), "type": kind, "minutes": mins, "kcal": round(float(kcal)),
                                        "distance_km": float(distance_km) if distance_km else None, "notes": str(notes or "")[:500]})
        self.changed.append(f"workout:{kind} {mins}min")
        return {"ok": True}

    # -- mail (the user's own mailboxes, through the same connections as the Mail app) --
    def _mbox(self, account: str = ""):
        from . import crypto
        if not self.mailbox:
            raise ValueError("mail is not available")
        accs = self.db.mail_accounts(self.uid)
        if not accs:
            raise ValueError("no mailbox connected — the user can add one in the Mail app")
        a = next((x for x in accs if account and account.lower() in (x["id"].lower(), x["email"].lower())), accs[0])
        acc, blob = self.db.mail_account(a["id"], self.uid)
        return acc, crypto.decrypt(self.mailbox.cfg.master_key, self.uid, blob), [x["email"] for x in accs]

    @staticmethod
    def _where(m, folder: str) -> str:
        from . import mail
        f = str(folder or "INBOX")
        if f.lower() in ("inbox", "archive", "junk", "trash", "sent", "drafts"):
            found = next((x["name"] for x in mail.folders(m) if x["role"] == f.lower()), None)
            if not found:
                raise ValueError(f"this mailbox has no {f} folder")
            return found
        return f

    async def mail_list(self, account: str = "", folder: str = "INBOX", unread: bool = False, query: str = "", limit: int = 20) -> dict:
        from . import mail
        acc, pw, emails = self._mbox(account)
        def go(m):
            where = self._where(m, folder)
            mail.select(m, where)
            uids = mail.search(m, str(query or "")[:100], bool(unread))[:max(1, min(int(limit or 20), 40))]
            return where, len(mail.search(m, "", True)), mail.headers(m, uids)
        where, unseen, items = await self.mailbox._imap(acc, pw, go)
        return {"account": acc["email"], "mailboxes": emails, "folder": where, "unread_in_folder": unseen,
                "letters": [{"uid": x["uid"], "from": x["from"], "from_email": x["from_email"], "subject": x["subject"],
                             "date": dt.datetime.fromtimestamp(x["date"]).strftime("%Y-%m-%d %H:%M") if x["date"] else "", "seen": x["seen"], "flagged": x["flagged"]} for x in items]}

    async def mail_read(self, uid, account: str = "", folder: str = "INBOX") -> dict:
        from . import mail
        acc, pw, _ = self._mbox(account)
        msg = await self.mailbox._imap(acc, pw, lambda m: mail.read_message(m, self._where(m, folder), int(uid), mark_seen=False))
        text = msg["text"] or re.sub(r"\s+", " ", re.sub(r"<(script|style)[^>]*>.*?</\1>|<[^>]+>", " ", msg["html"], flags=re.S | re.I))
        return {"uid": msg["uid"], "subject": msg["subject"], "from": msg["from"], "to": msg["to"], "text": text.strip()[:3000],
                "attachments": [a["name"] for a in msg["attachments"]]}

    async def mail_mark(self, uids, read: bool = True, account: str = "", folder: str = "INBOX") -> dict:
        from . import mail
        acc, pw, _ = self._mbox(account)
        ids = [int(x) for x in (uids or [])][:200]
        if not ids:
            raise ValueError("no letters given")
        await self.mailbox._imap(acc, pw, lambda m: mail.set_flag(m, self._where(m, folder), ids, "\\Seen", bool(read)))
        self.changed.append(f"mail:{len(ids)} · {'read' if read else 'unread'}")
        return {"ok": True}

    async def mail_move(self, uids, to: str, account: str = "", folder: str = "INBOX") -> dict:
        from . import mail
        acc, pw, _ = self._mbox(account)
        ids = [int(x) for x in (uids or [])][:200]
        if not ids:
            raise ValueError("no letters given")
        def go(m):
            src = self._where(m, folder)
            if str(to).lower() == "trash":
                return mail.delete(m, src, ids)
            mail.move(m, src, ids, self._where(m, to))
            return "moved"
        await self.mailbox._imap(acc, pw, go)
        self.changed.append(f"mail:{len(ids)} → {to}")
        return {"ok": True}

    async def arun(self, name: str, args: dict) -> dict:
        """run() for the agent loop: mail tools talk to the mail server, so they are awaited here."""
        res = self.run(name, args)
        if inspect.isawaitable(res):
            from . import mail
            try:
                res = await asyncio.wait_for(res, 60)
            except (ValueError, KeyError, TypeError, mail.MailError) as e:
                return {"error": str(e) or type(e).__name__}
            except asyncio.TimeoutError:
                return {"error": "the mail server did not answer in time"}
        return res

    def run(self, name: str, args: dict) -> dict:
        if name not in TOOLS:
            return {"error": f"unknown tool {name}"}
        if not self.can(TOOLS[name][0]):
            return {"error": f"the user has no access to the {TOOLS[name][0]} app"}
        try:
            return getattr(self, name)(**(args or {}))
        except TypeError as e:
            return {"error": f"bad arguments: {e}"}
        except (ValueError, KeyError) as e:
            return {"error": str(e)}


def system_prompt(lang: str, now: dt.datetime, available: list[str], name: str) -> str:
    tools = "\n".join(f"- {n}: {TOOLS[n][1]}" for n in available)
    return f"""You are the YanOS assistant for {name}. Today is {now:%A %Y-%m-%d}, local time {now:%H:%M}.
Answer in the user's language ({lang}) — short, friendly, concrete. You can read and change the user's YanOS data with tools:
{tools}

PROTOCOL — every message you send must be exactly one JSON object and nothing else:
  {{"tool": "<tool name>", "args": {{...}}}}   to use a tool (you will get its result back), or
  {{"reply": "<message for the user>"}}         when you are finished.
Rules: look data up with tools before answering questions about it; when the user asks you to plan, add or log something,
do it with the tools (several calls are fine) and then confirm briefly what you did; resolve relative dates
(tomorrow, next Monday) yourself; never invent ids; if a tool returns an error, explain it simply. Plain text only in replies
(you may use "- " lists, and **bold** for the important).
When tidying mail: list the letters first, group them (important / newsletters and shops / notifications / spam-like), say briefly
what matters, and only then archive, mark or delete — the user's explicit request or confirmation is needed for deleting."""


def parse(text: str) -> dict:
    """Pull the first JSON object out of a model answer (models sometimes wrap it in ``` fences)."""
    s = text.strip()
    if s.startswith("```"):
        s = re.sub(r"^```[a-z]*\s*|\s*```$", "", s)
    try:
        v = json.loads(s)
        return v if isinstance(v, dict) else {"reply": text}
    except ValueError:
        m = re.search(r"\{.*\}", s, re.S)
        if m:
            try:
                v = json.loads(m.group(0))
                if isinstance(v, dict):
                    return v
            except ValueError:
                pass
        return {"reply": text}


async def converse(call_ai, tools: Tools, system: str, history: list[dict]) -> dict:
    """Run the agent loop. call_ai(system, messages) -> str. Returns {"reply", "changed", "steps"}."""
    msgs = list(history)
    steps = []
    for _ in range(STEPS):
        answer = parse(await call_ai(system, msgs))
        if "tool" in answer:
            name, args = str(answer.get("tool")), answer.get("args") if isinstance(answer.get("args"), dict) else {}
            result = await tools.arun(name, args)
            steps.append(name)
            msgs.append({"role": "assistant", "text": json.dumps({"tool": name, "args": args}, ensure_ascii=False)})
            msgs.append({"role": "user", "text": "TOOL RESULT " + json.dumps(result, ensure_ascii=False, default=str)[:12000]})
            continue
        reply = answer.get("reply")
        if not isinstance(reply, str):                     # a model that answered {"answer": ...} or similar
            reply = next((v for v in answer.values() if isinstance(v, str) and v.strip()), "")
        return {"reply": reply.strip(), "changed": tools.changed, "steps": steps}
    # too many steps: one more call that must only answer (what was done, what is left)
    msgs.append({"role": "user", "text": 'Stop using tools now. Answer the user with {"reply": "..."}: what you did and what is left.'})
    try:
        answer = parse(await call_ai(system, msgs))
        reply = answer.get("reply") if isinstance(answer.get("reply"), str) else ""
    except Exception:  # noqa: BLE001
        reply = ""
    return {"reply": reply.strip(), "changed": tools.changed, "steps": steps}
