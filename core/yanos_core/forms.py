"""Questionnaires at forms.<domain>/<id>: a public page anyone with the link fills in, no login, no cookies.

A form is a JSON file in forms/ of the release (the questions and their languages; one set of terms for all at
/terms); a link is made in the
admin from one of them, with its own random id, a label, a deadline and a cap on how many answers it takes. Every
answer goes to the owner in Telegram as a JSON file from the YanOS bot and stays in <data>/forms.db for the admin to
download (for up to a year). The JSON carries the questions' own text in the language it was filled in, so it reads
without the form file: it is meant to be handed to an AI for analysis as it is.

Spam: the page gets a signed ticket when it opens and the answer is only taken with one older than the form's
min_seconds; a hidden field catches bots that fill in everything; answers per address are limited; a link takes
at most its cap and nothing after its deadline. Values are checked against the form: unknown keys are dropped.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import math
import re
import secrets
import time
from pathlib import Path

from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, Response
from starlette.routing import Route

from . import public_site
from .auth import client_ip
from .fmt import esc
from .gamehost import SmallDB

log = logging.getLogger("yanos.forms")

FORMS = Path(__file__).resolve().parents[2] / "forms"
WEB = Path(__file__).parent / "web" / "forms"
ID_RE = re.compile(r"^[A-Za-z0-9_-]{16,40}$")
NAME_RE = re.compile(r"^[a-z0-9-]{1,40}$")
KEEP = 365 * 86400                     # answers are deleted after a year
TEXT_MAX, BODY_MAX = 4000, 256 * 1024
PER_IP_HOUR, PER_IP_DAY = 3, 8         # answers from one address (all links together)
MISSES_PER_HOUR = 40                   # unknown link ids asked from one address before it is turned away
HEADERS = {
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                               "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow",
    "cache-control": "no-store",
}
STATIC = {"/f.css": "text/css; charset=utf-8", "/f.js": "text/javascript; charset=utf-8", "/logo.svg": "image/svg+xml",
          "/terms": "text/html; charset=utf-8"}         # /terms: the terms of use of every form, in English
SCHEMA = """
CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, form TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL, expires INTEGER NOT NULL, max_answers INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS answers (id INTEGER PRIMARY KEY AUTOINCREMENT, link TEXT NOT NULL, created INTEGER NOT NULL,
  data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS answers_link ON answers(link);
"""


def load_forms(root: Path = FORMS) -> dict[str, dict]:
    out = {}
    for p in sorted(root.glob("*.json")):
        try:
            f = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            log.warning("form %s: %s", p.name, e)
            continue
        if NAME_RE.match(p.stem) and f.get("langs") and f.get("sections"):
            f["id"] = p.stem
            for _, it in items(f):           # options may be written short: ["value", "text in lang 1", "text in lang 2"]
                it["options"] = [{"v": o[0], "t": o[1:] if len(o) > 2 else o[1]} if isinstance(o, list) else o
                                 for o in it.get("options", [])]
            out[p.stem] = f
    return out


def tr(v, lang: str, langs: list[str]) -> str:
    """A text of the form in one language: a plain string, {lang: text}, or [text, …] in the order of the form's
    languages (the first language as fallback)."""
    if isinstance(v, list):
        i = langs.index(lang) if lang in langs else 0
        return str(v[i] if i < len(v) else v[0]) if v else ""
    if isinstance(v, dict):
        return str(v.get(lang) or v.get(langs[0]) or next(iter(v.values()), ""))
    return "" if v is None else str(v)


def items(form: dict):
    for s in form["sections"]:
        for it in s.get("items", []):
            yield s, it


def public(form: dict) -> dict:
    """The form as the page gets it: everything but the right answers of the tasks and the note for the AI."""
    def strip(it):
        return {k: v for k, v in it.items() if k not in ("answer", "accept", "criteria")}
    return {"id": form["id"], "langs": form["langs"], "title": form.get("title"), "intro": form.get("intro"),
            "minutes": form.get("minutes"), "done": form.get("done"),
            "sections": [{**{k: v for k, v in s.items() if k != "items"}, "items": [strip(i) for i in s.get("items", [])]}
                         for s in form["sections"]]}


def shown(cond, answers: dict) -> bool:
    """show_if: {key: [values]} — all keys must match (a multi answer matches when it has one of the values);
    a list of such dicts matches when any of them does."""
    if not cond:
        return True
    if isinstance(cond, list):
        return any(shown(c, answers) for c in cond)
    for key, want in cond.items():
        v = answers.get(key)
        got = set(v) if isinstance(v, list) else {v}
        if not got & set(want if isinstance(want, list) else [want]):
            return False
    return True


def clean_value(it: dict, v):
    """The answer to one item as the form allows it, or None (not answered)."""
    t = it.get("kind") if it["type"] == "task" else it["type"]
    opts = {o["v"] for o in it.get("options", [])}
    if v is None or v == "" or v == []:
        return None
    if v == "__idk__" and it["type"] == "task":
        return v
    if t == "single":
        return v if isinstance(v, str) and v in opts else None
    if t == "multi":
        if not isinstance(v, list):
            return None
        vals = [x for x in dict.fromkeys(v) if isinstance(x, str) and x in opts]
        return vals[: it.get("max") or len(opts)] or None
    if t == "scale":
        lo, hi = it.get("min", 1), it.get("max", 5)
        return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi and v == int(v) else None
    if t == "number":
        try:
            n = float(str(v).replace(",", ".").strip())
        except ValueError:
            return None
        return n if math.isfinite(n) and abs(n) < 1e9 else None
    if t == "text":
        return v.strip()[:TEXT_MAX] or None if isinstance(v, str) else None
    return None


def norm(s: str) -> str:
    return re.sub(r"[\s.,;:!?«»\"'`]+", " ", str(s).lower()).strip()


def correct(it: dict, v) -> bool | None:
    """Whether a task was solved: None for open tasks (the AI judges them by "criteria")."""
    if v == "__idk__":
        return False
    if "answer" in it:
        a = it["answer"]
        if isinstance(a, list):
            return isinstance(v, list) and set(v) == set(a)
        if isinstance(a, (int, float)):
            return isinstance(v, (int, float)) and abs(v - a) < 1e-6
        return v == a
    if "accept" in it:
        return any(norm(x) in norm(v) for x in it["accept"]) if isinstance(v, str) else False
    return None


def build(form: dict, lang: str, raw: dict, timing: dict, started: int, now: int, meta: dict, link: dict, n: int) -> dict:
    """The answer as the owner (and the AI) gets it: questions in words, chosen options in words, task results."""
    langs = form["langs"]
    T = lambda v: tr(v, lang, langs)  # noqa: E731
    vals: dict = {}
    for s, it in items(form):
        if it["type"] in ("info",):
            continue
        v = clean_value(it, raw.get(it["key"]))
        if v is not None:
            vals[it["key"]] = v
    answers, tasks, scores = [], [], {}
    for s, it in items(form):
        if it["type"] == "info" or not shown(s.get("show_if"), vals) or not shown(it.get("show_if"), vals):
            continue
        key, v = it["key"], vals.get(it["key"])
        names = {o["v"]: T(o["t"]) for o in it.get("options", [])}
        words = ([names.get(x, x) for x in v] if isinstance(v, list) else names.get(v, v)) if v not in (None, "__idk__") else None
        other = raw.get(key + "__other")
        other = other.strip()[:TEXT_MAX] if isinstance(other, str) and it.get("other") and other.strip() else None
        if it["type"] == "task":
            ok = correct(it, v) if v is not None else None
            sec = timing.get(key)
            row = {"key": key, "area": it.get("area", ""), "level": it.get("level", 1), "question": T(it["q"]),
                   "answer": words, "correct": ok, "skipped": v is None or v == "__idk__", "idk": v == "__idk__",
                   "time_sec": int(sec) if isinstance(sec, (int, float)) and 0 <= sec < 86400 else None,
                   "recommended_sec": it.get("sec")}
            if it.get("criteria"):
                row["criteria"] = T(it["criteria"])
            if "answer" in it or "accept" in it:
                a = it.get("answer", it.get("accept"))
                row["right_answer"] = [names.get(x, x) for x in a] if isinstance(a, list) else names.get(a, a)
            tasks.append(row)
            sc = scores.setdefault(it.get("area", "other"), {"correct": 0, "wrong": 0, "idk": 0, "open": 0, "total": 0})
            sc["total"] += 1
            if ok is None and v is not None:
                sc["open"] += 1
            elif ok:
                sc["correct"] += 1
            elif v == "__idk__" or v is None:
                sc["idk"] += 1
            else:
                sc["wrong"] += 1
            continue
        row = {"section": s["id"], "key": key, "type": it["type"], "question": T(it["q"]), "value": v, "answer": words,
               "skipped": v is None and not other}
        if other:
            row["other"] = other
        if it["type"] == "scale":
            row["scale"] = f'{it.get("min", 1)}–{it.get("max", 5)}: {T(it.get("lo"))} … {T(it.get("hi"))}'.strip(" :…")
        answers.append(row)
    return {
        "schema_version": "1.0",
        "form": {"id": form["id"], "title": T(form.get("title"))},
        "link": {"id": link["id"], "label": link["label"], "answer_no": n, "max_answers": link["max_answers"]},
        "language": lang,
        "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started)),
        "submitted_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
        "duration_min": round((now - started) / 60),
        "answered": sum(1 for a in answers if not a["skipped"]), "questions": len(answers),
        "answers": answers, "tasks": tasks, "scores": scores,
        "meta": {k: str(meta[k])[:40] for k in ("device", "screen", "lang_switches") if k in meta},
        **({"for_ai": T(form["ai"])} if form.get("ai") else {}),
    }


class Forms:
    def __init__(self, cfg, bot, forms_dir: Path = FORMS):
        self.cfg, self.bot, self.dir = cfg, bot, forms_dir
        self.host = f"forms.{cfg.domain}"
        self._db: SmallDB | None = None
        self.key = hmac.new(cfg.master_key, b"yanos-forms-ticket", hashlib.sha256).digest()
        self._forms: dict | None = None
        self._hits: dict[str, list[float]] = {}

    @property
    def db(self) -> SmallDB:
        """Opened on first use, not while the core starts: creating the file right after an update can wait long on
        the Pi's SD card, and the core must answer its health check in time."""
        if self._db is None:
            self._db = SmallDB(self.cfg.data_dir / "forms.db", SCHEMA)
        return self._db

    @property
    def forms(self) -> dict:
        if self._forms is None:
            self._forms = load_forms(self.dir)
        return self._forms

    # --- links -----------------------------------------------------------------------------------
    def link(self, lid: str) -> dict | None:
        if not ID_RE.match(lid or ""):
            return None
        r = self.db._q("SELECT * FROM links WHERE id=?", (lid,))
        return dict(r[0]) if r else None

    def count(self, lid: str) -> int:
        return self.db._q("SELECT COUNT(*) n FROM answers WHERE link=?", (lid,))[0]["n"]

    def state(self, link: dict, now: float | None = None) -> str:
        now = now or time.time()
        if link["closed"]:
            return "closed"
        if now >= link["expires"]:
            return "expired"
        if self.count(link["id"]) >= link["max_answers"]:
            return "full"
        return "open"

    def create(self, form: str, label: str = "", days: float = 3, max_answers: int = 5) -> dict:
        if form not in self.forms:
            raise ValueError("form")
        lid, now = secrets.token_urlsafe(18), int(time.time())
        days = min(max(float(days or 3), 1 / 24), 365)
        self.db._q("INSERT INTO links (id, form, label, created, expires, max_answers) VALUES (?,?,?,?,?,?)",
                   (lid, form, str(label or "")[:80], now, now + int(days * 86400), min(max(int(max_answers or 5), 1), 1000)))
        return self.view(self.link(lid))

    def url(self, lid: str) -> str:
        return f"https://{self.host}/{lid}"

    def view(self, link: dict) -> dict:
        f = self.forms.get(link["form"], {})
        return {**link, "url": self.url(link["id"]), "answers": self.count(link["id"]), "state": self.state(link),
                "title": tr(f.get("title"), "ru", f.get("langs") or ["ru"]) or link["form"]}

    def purge(self) -> None:
        self.db._q("DELETE FROM answers WHERE created < ?", (int(time.time()) - KEEP,))

    # --- the ticket a page gets when it opens: when it opened, signed ------------------------------
    def ticket(self, lid: str, now: int | None = None) -> str:
        ts = str(int(now or time.time()))
        return ts + "." + hmac.new(self.key, f"{lid}.{ts}".encode(), hashlib.sha256).hexdigest()[:32]

    def ticket_time(self, lid: str, t: str) -> int | None:
        ts, _, mac = str(t or "").partition(".")
        if not ts.isdigit() or not hmac.compare_digest(self.ticket(lid, int(ts)), t):
            return None
        return int(ts)

    def _limited(self, bucket: str, n: int, window: float) -> bool:
        now = time.monotonic()
        hits = [t for t in self._hits.get(bucket, []) if now - t < window]
        self._hits[bucket] = hits
        if len(self._hits) > 5000:                   # forget quiet addresses
            self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] < 86400}
        return len(hits) >= n

    def _hit(self, bucket: str) -> None:
        self._hits.setdefault(bucket, []).append(time.monotonic())

    # --- the public side ---------------------------------------------------------------------------
    async def serve(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            return await Response(status_code=404)(scope, receive, send)
        path, method = scope.get("path", "/"), scope["method"]
        if path in STATIC and method in ("GET", "HEAD"):
            versioned = b"v=" in scope.get("query_string", b"")
            cache = "public, max-age=31536000, immutable" if versioned else "public, max-age=300"
            name = "terms.html" if path == "/terms" else path.lstrip("/")
            if path == "/terms":
                return await HTMLResponse(public_site.stamp((WEB / name).read_text(encoding="utf-8"), WEB),
                                          headers={**HEADERS, "cache-control": "no-cache"})(scope, receive, send)
            resp = FileResponse(WEB / name, media_type=STATIC[path], headers={**HEADERS, "cache-control": cache})
            return await resp(scope, receive, send)
        request = Request(scope, receive)
        if path.startswith("/api/"):
            lid = path[5:]
            if method == "GET":
                return await self.api_get(request, lid)(scope, receive, send)
            if method == "POST":
                return await (await self.api_post(request, lid))(scope, receive, send)
            return await Response(status_code=405, headers=HEADERS)(scope, receive, send)
        if method in ("GET", "HEAD") and ID_RE.match(path.lstrip("/")):
            page = public_site.stamp((WEB / "index.html").read_text(encoding="utf-8"), WEB)   # f.js?v=<hash>
            return await HTMLResponse(page, headers=HEADERS)(scope, receive, send)
        await Response("Not found", status_code=404, headers=HEADERS)(scope, receive, send)

    def _ip(self, request: Request) -> str:
        return hashlib.sha256(self.key + client_ip(request).encode()).hexdigest()[:16]

    def api_get(self, request: Request, lid: str) -> Response:
        ip = self._ip(request)
        if self._limited("miss:" + ip, MISSES_PER_HOUR, 3600):
            return JSONResponse({"error": "busy"}, status_code=429, headers=HEADERS)
        link = self.link(lid)
        form = self.forms.get(link["form"]) if link else None
        if not form:
            self._hit("miss:" + ip)
            return JSONResponse({"error": "missing"}, status_code=404, headers=HEADERS)
        st = self.state(link)
        out = {"state": st, "expires": link["expires"], "now": int(time.time()), "form": public(form)}
        if st == "open":
            out["ticket"] = self.ticket(lid)
        return JSONResponse(out, headers=HEADERS)

    async def api_post(self, request: Request, lid: str) -> Response:
        ip = self._ip(request)
        if int(request.headers.get("content-length") or 0) > BODY_MAX:
            return JSONResponse({"error": "big"}, status_code=413, headers=HEADERS)
        body = await request.body()
        link = self.link(lid)
        form = self.forms.get(link["form"]) if link else None
        if not form or len(body) > BODY_MAX:
            return JSONResponse({"error": "missing"}, status_code=404, headers=HEADERS)
        st = self.state(link)
        if st != "open":
            return JSONResponse({"error": st}, status_code=410, headers=HEADERS)
        if self._limited("h:" + ip, PER_IP_HOUR, 3600) or self._limited("d:" + ip, PER_IP_DAY, 86400):
            return JSONResponse({"error": "busy"}, status_code=429, headers=HEADERS)
        try:
            b = json.loads(body)
            raw, timing, meta = b.get("answers") or {}, b.get("time") or {}, b.get("meta") or {}
            assert isinstance(raw, dict) and isinstance(timing, dict) and isinstance(meta, dict)
        except (ValueError, AssertionError, AttributeError):
            return JSONResponse({"error": "bad"}, status_code=400, headers=HEADERS)
        now = int(time.time())
        started = self.ticket_time(lid, b.get("ticket", ""))
        if started is None or now - started > 30 * 86400:
            return JSONResponse({"error": "ticket"}, status_code=400, headers=HEADERS)
        self._hit("h:" + ip), self._hit("d:" + ip)
        if b.get("website") or now - started < int(form.get("min_seconds", 30)):
            log.info("form %s: an answer taken for a bot (%ss)", lid[:6], now - started)
            return JSONResponse({"ok": True}, headers=HEADERS)     # a bot: it sees success and nothing is kept
        lang = b.get("lang") if b.get("lang") in form["langs"] else form["langs"][0]
        n = self.count(lid) + 1
        data = build(form, lang, raw, timing, started, now, meta, link, n)
        if not data["answered"] and not any(not t["skipped"] for t in data["tasks"]):
            return JSONResponse({"error": "empty"}, status_code=400, headers=HEADERS)
        self.db._q("INSERT INTO answers (link, created, data) VALUES (?,?,?)", (lid, now, json.dumps(data, ensure_ascii=False)))
        self.purge()
        await self.send_owner(form, link, data, n)
        return JSONResponse({"ok": True}, headers=HEADERS)

    async def send_owner(self, form: dict, link: dict, data: dict, n: int) -> None:
        if not getattr(self.bot, "enabled", False):
            return
        title = tr(form.get("title"), "ru", form["langs"])
        caption = (f"📝 <b>{esc(title)}</b>" + (f" · {esc(link['label'])}" if link["label"] else "") +
                   f"\nОтвет {n} из {link['max_answers']} · {data['duration_min']} мин · {data['language']}"
                   f" · {data['answered']}/{data['questions']} вопросов" + (f" · задач {len(data['tasks'])}" if data["tasks"] else ""))
        slug = re.sub(r"[^\w-]+", "-", link["label"] or link["id"][:8]).strip("-")[:30] or "answer"
        name = f"{form['id']}-{slug}-{n}.json"
        try:
            await self.bot.send_file(self.cfg.owner_id, name, json.dumps(data, ensure_ascii=False, indent=1).encode(),
                                     "application/json", caption)
        except Exception as e:  # noqa: BLE001 — the answer is kept; the admin has it anyway
            log.warning("form answer to Telegram: %s", type(e).__name__)

    # --- the admin (owner only; wrapped by Admin._guard) -----------------------------------------------
    def admin_routes(self) -> list[Route]:
        return [Route("/api/forms", self.a_list), Route("/api/forms", self.a_create, methods=["POST"]),
                Route("/api/forms/{lid}", self.a_link), Route("/api/forms/{lid}", self.a_delete, methods=["DELETE"]),
                Route("/api/forms/{lid}/close", self.a_close, methods=["POST"]),
                Route("/api/forms/{lid}/all.json", self.a_all), Route("/api/forms/{lid}/{n:int}.json", self.a_one)]

    async def a_list(self, request: Request) -> Response:
        self._forms = None                                   # a new release may bring new forms
        self.purge()
        links = [self.view(dict(r)) for r in self.db._q("SELECT * FROM links ORDER BY created DESC")]
        forms = [{"id": f["id"], "title": tr(f.get("title"), "ru", f["langs"]), "langs": f["langs"],
                  "questions": sum(1 for _ in items(f))} for f in self.forms.values()]
        return JSONResponse({"links": links, "forms": forms})

    async def a_create(self, request: Request) -> Response:
        b = await request.json()
        try:
            return JSONResponse(self.create(str(b.get("form", "")), str(b.get("label") or ""), b.get("days") or 3,
                                            b.get("max_answers") or 5))
        except (ValueError, TypeError):
            return JSONResponse({"error": "form"}, status_code=400)

    async def a_link(self, request: Request) -> Response:
        link = self.link(request.path_params["lid"])
        if not link:
            return Response(status_code=404)
        rows = self.db._q("SELECT id, created, data FROM answers WHERE link=? ORDER BY id", (link["id"],))
        subs = []
        for i, r in enumerate(rows, 1):
            d = json.loads(r["data"])
            subs.append({"n": i, "created": r["created"], "language": d.get("language"), "minutes": d.get("duration_min"),
                         "answered": d.get("answered"), "questions": d.get("questions")})
        return JSONResponse({**self.view(link), "subs": subs})

    def _rows(self, lid: str) -> list:
        return [json.loads(r["data"]) for r in self.db._q("SELECT data FROM answers WHERE link=? ORDER BY id", (lid,))]

    def _download(self, data, name: str) -> Response:
        return Response(json.dumps(data, ensure_ascii=False, indent=1), media_type="application/json; charset=utf-8",
                        headers={"content-disposition": f'attachment; filename="{name}"', "cache-control": "no-store"})

    async def a_one(self, request: Request) -> Response:
        lid, n = request.path_params["lid"], request.path_params["n"]
        rows = self._rows(lid) if self.link(lid) else []
        if not 1 <= n <= len(rows):
            return Response(status_code=404)
        return self._download(rows[n - 1], f"{self.link(lid)['form']}-{lid[:6]}-{n}.json")

    async def a_all(self, request: Request) -> Response:
        link = self.link(request.path_params["lid"])
        if not link:
            return Response(status_code=404)
        return self._download(self._rows(link["id"]), f"{link['form']}-{link['id'][:6]}-all.json")

    async def a_close(self, request: Request) -> Response:
        self.db._q("UPDATE links SET closed=1 WHERE id=?", (request.path_params["lid"],))
        return JSONResponse({"ok": True})

    async def a_delete(self, request: Request) -> Response:
        lid = request.path_params["lid"]
        self.db._q("DELETE FROM answers WHERE link=?", (lid,))
        self.db._q("DELETE FROM links WHERE id=?", (lid,))
        return JSONResponse({"ok": True})
