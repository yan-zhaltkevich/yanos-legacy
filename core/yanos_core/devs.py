"""Developer accounts: people the owner trusts can send their own apps (a ZIP without a server, see APPS.md) for review.

The owner gives or takes a developer account in the admin (a person's page). A developer sees "For developers" in
YanOS: the guide, the AI prompt and the packing script to download, "Send an app", and their apps with what happened
to each version (waiting, published, sent back with the owner's note). Nothing a developer sends is visible to
anyone before the owner approves it: the ZIP waits in the core's data folder; on approval it is installed like an
app uploaded in the admin (its own play-<id> address, sandboxed, talks to YanOS only through the SDK). A new app is
first open only to its developer (the owner then sets prices and who may use it); an update keeps everything.
A developer can update only their own apps.
"""
from __future__ import annotations

import io
import json
import posixpath
import secrets
import time
import zipfile
from pathlib import Path

from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .fmt import esc
from .staticapps import MAX_FILES, UNPACKED_LIMIT, ZIP_LIMIT, AppError, StaticApps

ROOT = Path(__file__).resolve().parents[2]
PENDING_LIMIT = 3                      # submissions waiting at once per developer
KIT = [  # (path in the repository, name in the kit)
    ("docs/dev/README.md", "README.md"),
    ("docs/dev/RULES.md", "RULES.md"),
    ("docs/ai/PROMPT_APP.md", "PROMPT_APP.md"),
    ("docs/dev/README.ru.md", "README.ru.md"),
    ("docs/dev/RULES.ru.md", "RULES.ru.md"),
    ("docs/ai/PROMPT_APP.ru.md", "PROMPT_APP.ru.md"),
    ("docs/ai/yanos-pack.py", "yanos-pack.py"),
    ("APPS.md", "APPS.md"),
]
EXAMPLE = ROOT / "projects" / "static-apps" / "minesweeper"


def inspect(data: bytes) -> dict:
    """What a ZIP holds, checked the same way the install checks it (nothing is unpacked): manifest, size, files."""
    if len(data) > ZIP_LIMIT:
        raise AppError("too_large")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise AppError("bad_zip") from None
    infos = [i for i in z.infolist() if not i.is_dir()]
    if not infos:
        raise AppError("empty")
    if len(infos) > MAX_FILES or sum(i.file_size for i in infos) > UNPACKED_LIMIT:
        raise AppError("too_large")
    names = [i.filename.replace("\\", "/") for i in infos]
    tops = {n.split("/", 1)[0] for n in names}
    prefix = next(iter(tops)) + "/" if len(tops) == 1 and all("/" in n for n in names) else ""
    for n in names:
        rel = posixpath.normpath(n[len(prefix):])
        if rel.startswith("../") or rel.startswith("/") or rel == ".." or ":" in rel:
            raise AppError("bad_path")
    if prefix + "index.html" not in names:
        raise AppError("no_index")
    manifest = {}
    if prefix + "yanos.json" in names:
        try:
            manifest = json.loads(z.read(prefix + "yanos.json").decode("utf-8-sig"))
        except (ValueError, UnicodeDecodeError):
            raise AppError("bad_manifest") from None
        if not isinstance(manifest, dict):
            raise AppError("bad_manifest")
    title = manifest.get("title")
    if isinstance(title, dict):
        title = title.get("en") or next((str(v) for v in title.values() if v), "")
    return {"manifest": manifest, "title": str(title or prefix.strip("/") or "App")[:60], "files": len(infos),
            "sdk": b"/_yanos/sdk.js" in z.read(prefix + "index.html")}


class Devs:
    def __init__(self, cfg, db, bot, notices, is_owner):
        self.cfg, self.db, self.bot, self.notices, self.is_owner = cfg, db, bot, notices, is_owner
        self.dir = Path(cfg.data_dir) / "dev-submissions"

    # --- who is a developer ---------------------------------------------------------------------
    def is_dev(self, tg: int) -> bool:
        return bool(self.db._q("SELECT 1 FROM developers WHERE tg_id=?", (tg,)))

    def set_dev(self, tg: int, on: bool, by: int) -> None:
        if on:
            self.db._q("INSERT OR IGNORE INTO developers(tg_id, granted_by, created_at) VALUES (?,?,?)", (tg, by, int(time.time())))
        else:
            self.db._q("DELETE FROM developers WHERE tg_id=?", (tg,))
            self.db._q("UPDATE dev_submissions SET status='withdrawn' WHERE tg_id=? AND status='pending'", (tg,))

    metrics = registry = None              # set by YanOS: process numbers of the projects developers look after

    def name_of(self, tg: int) -> str:
        u = self.db.get_user(tg) or {}
        return " ".join(x for x in (u.get("first_name"), u.get("last_name")) if x) or (u.get("username") and "@" + u["username"]) or str(tg)

    def project_devs(self, app: str) -> list[int]:
        return [r[0] for r in self.db._q("SELECT tg_id FROM dev_projects WHERE app=?", (app,))]

    def set_project_devs(self, app: str, ids: list[int]) -> None:
        self.db._q("DELETE FROM dev_projects WHERE app=?", (app,))
        for t in ids:
            self.db._q("INSERT OR IGNORE INTO dev_projects(app, tg_id) VALUES (?,?)", (app, t))

    def projects_of(self, tg: int) -> list[str]:
        return [r[0] for r in self.db._q("SELECT app FROM dev_projects WHERE tg_id=?", (tg,))]

    def project_stats(self, app: str) -> dict:
        """Who comes to a project through YanOS (people and minutes by day) and how its process is doing."""
        import datetime as dt
        today = dt.date.today()
        days = [(today - dt.timedelta(days=i)).isoformat() for i in range(29, -1, -1)]
        rows = self.db._q("SELECT day, COUNT(DISTINCT tg_id), SUM(seconds) FROM app_time WHERE app=? AND day>=? GROUP BY day", (app, days[0]))
        by = {r[0]: (r[1], r[2] or 0) for r in rows}

        def uniq(n):
            return self.db._q("SELECT COUNT(DISTINCT tg_id) FROM app_time WHERE app=? AND day>=?", (app, days[-n]))[0][0]
        out = {"app": app, "today": uniq(1), "week": uniq(7), "month": uniq(30),
               "minutes_week": round(sum(by.get(d, (0, 0))[1] for d in days[-7:]) / 60),
               "daily": [{"day": d, "people": by.get(d, (0, 0))[0], "minutes": round(by.get(d, (0, 0))[1] / 60)} for d in days[-14:]], "process": None}
        p = self.registry.get(app[2:]) if self.registry and app.startswith("p.") else None
        if p and self.metrics:
            unit = p.unit if p.has_process else next((e.unit for e in self.cfg.externals if e.unit.split(".")[0] == p.name), None)
            st = self.metrics.units.get(unit, {}) if unit else {}
            if st:
                out["process"] = {"active": st.get("active", "unknown"), "cpu": st.get("cpu"), "rss": st.get("rss", 0), "restarts": st.get("restarts", 0)}
            out["title"] = p.title
        return out

    def developers(self) -> list[int]:
        return [r[0] for r in self.db._q("SELECT tg_id FROM developers ORDER BY created_at")]

    def my_apps(self, tg: int) -> list[dict]:
        return [c for c in self.db.custom_apps() if c.get("kind") == "static" and c.get("dev") == tg]

    @staticmethod
    def _row(r) -> dict:
        d = dict(r)
        d["manifest"] = json.loads(d["manifest"] or "{}")
        return d

    def submissions(self, tg: int | None = None, status: str | None = None, limit: int = 100) -> list[dict]:
        sql, args = "SELECT * FROM dev_submissions WHERE 1=1", []
        if tg is not None:
            sql += " AND tg_id=?"; args.append(tg)
        if status:
            sql += " AND status=?"; args.append(status)
        return [self._row(r) for r in self.db._q(sql + " ORDER BY created DESC LIMIT ?", (*args, limit))]

    def submission(self, sid: str) -> dict | None:
        rows = self.db._q("SELECT * FROM dev_submissions WHERE id=?", (sid,))
        return self._row(rows[0]) if rows else None

    # --- the developer's side (YanOS) -------------------------------------------------------------
    def launcher_routes(self, guard) -> list[Route]:
        r = [Route("/api/dev", self.dev_home), Route("/api/dev/submit", self.submit, methods=["POST"]),
             Route("/api/dev/kit.zip", self.kit), Route("/api/dev/submissions/{id}", self.withdraw, methods=["DELETE"]),
             Route("/api/dev/request", self.request_dev, methods=["POST"])]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _dev_ok(self, request: Request) -> bool:
        u = request.state.user
        return self.is_owner(u) or self.is_dev(u["tg_id"])

    async def request_dev(self, request: Request) -> Response:
        """Someone asks to become a developer: the owner gets it in the bot with "yes / no" (once a day per person)."""
        u = request.state.user
        uid = u["tg_id"]
        if self.is_dev(uid) or self.is_owner(u):
            return JSONResponse({"ok": True, "already": True})
        key = f"devreq:{uid}"
        if time.time() - float(self.db.kv_get(key) or 0) < 86400:
            return JSONResponse({"ok": True, "waiting": True})
        try:
            about = str((await request.json()).get("about") or "").strip()[:800]
        except (ValueError, AttributeError):
            about = ""
        self.db.kv_set(key, str(time.time()))
        self.db.audit(uid, "dev_request", "", about[:200])
        if self.bot.enabled:
            try:
                await self.bot.send(self.cfg.owner_id, f"🛠 <b>Хочет стать разработчиком</b>: {esc(u.get('first_name') or str(uid))} (<code>{uid}</code>)"
                                    + (f"\n\n{esc(about)}" if about else ""),
                                    reply_markup={"inline_keyboard": [[{"text": "✅ Дать доступ", "callback_data": f"dr:a:{uid}"},
                                                                       {"text": "✖ Нет", "callback_data": f"dr:r:{uid}"}]]})
            except Exception:  # noqa: BLE001
                pass
        return JSONResponse({"ok": True})

    async def grant_from_bot(self, tg: int, yes: bool, owner: int) -> None:
        """The owner's answer in the bot to a developer request."""
        if yes:
            self.set_dev(tg, True, owner)
            self.db.audit(owner, "dev_granted", str(tg))
        await self._tell(tg, "dev.tg_granted" if yes else "dev.tg_declined")

    async def dev_home(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        if not self._dev_ok(request):
            return JSONResponse({"is_dev": False})
        apps = [{"id": a["id"], "title": a.get("title", {}), "icon": a.get("icon", ""), "url": a.get("url", ""),
                 "icon_url": f"/_yanos/app-icon/{a['id']}?v={a.get('icon_v', 0)}" if a.get("icon_file") else "",
                 "version": a.get("app_version", ""), "updated": max([v.get("at", 0) for v in a.get("versions", [])] or [0])} for a in self.my_apps(uid)]
        subs = [{k: s[k] for k in ("id", "app_id", "title", "size", "files", "status", "note", "created", "reviewed", "result_app")}
                | {"version": str(s["manifest"].get("version") or "")[:20]} for s in self.submissions(uid, limit=50)]
        projects = [self.project_stats(a) for a in self.projects_of(uid)]
        return JSONResponse({"is_dev": True, "apps": apps, "submissions": subs, "pending_limit": PENDING_LIMIT, "projects": projects})

    async def submit(self, request: Request) -> Response:
        """A ZIP for review: a new app, or a new version of one of my apps (?app=x.<slug>)."""
        uid = request.state.user["tg_id"]
        if not self._dev_ok(request):
            return Response(status_code=404)
        app_id = request.query_params.get("app") or ""
        if app_id and not any(a["id"] == app_id for a in self.my_apps(uid)):
            return JSONResponse({"error": "not_yours"}, status_code=403)
        if len(self.submissions(uid, "pending")) >= PENDING_LIMIT:
            return JSONResponse({"error": "too_many"}, status_code=429)
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > ZIP_LIMIT:
                return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            info = inspect(bytes(body))
        except AppError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        sid = secrets.token_urlsafe(9)
        self.dir.mkdir(parents=True, exist_ok=True)
        (self.dir / f"{sid}.zip").write_bytes(bytes(body))
        self.db._q("INSERT INTO dev_submissions(id, tg_id, app_id, title, manifest, size, files, status, created) VALUES (?,?,?,?,?,?,?,?,?)",
                   (sid, uid, app_id, info["title"], json.dumps(info["manifest"], ensure_ascii=False)[:20000], len(body), info["files"], "pending", int(time.time())))
        self.db.audit(uid, "dev_submit", sid, app_id or info["title"])
        who = request.state.user.get("first_name") or str(uid)
        self.notices.add(self.cfg.owner_id, "dev_submit", {"name": who, "app": info["title"]}, "")
        if self.bot.enabled:
            try:
                await self.bot.send(self.cfg.owner_id, f"🧩 {esc(who)} прислал(а) приложение на проверку: <b>{esc(info['title'])}</b>"
                                    f"{' (обновление)' if app_id else ''}{' v' + esc(str(info['manifest'].get('version'))) if info['manifest'].get('version') else ''}"
                                    f" · {info['files']} файлов, {round(len(body) / 1048576, 1)} МБ.\nПосмотреть можно в админке → «Проверка приложений».",
                                    reply_markup={"inline_keyboard": [[{"text": "✅ Опубликовать", "callback_data": f"dv:a:{sid}"},
                                                                       {"text": "✖ Вернуть", "callback_data": f"dv:r:{sid}"}]]})
            except Exception:  # noqa: BLE001
                pass
        return JSONResponse({"ok": True, "id": sid, "title": info["title"], "sdk": info["sdk"]})

    async def withdraw(self, request: Request) -> Response:
        s = self.submission(request.path_params["id"])
        if not s or s["tg_id"] != request.state.user["tg_id"] or s["status"] != "pending":
            return Response(status_code=404)
        self.db._q("UPDATE dev_submissions SET status='withdrawn' WHERE id=?", (s["id"],))
        (self.dir / f"{s['id']}.zip").unlink(missing_ok=True)
        return JSONResponse({"ok": True})

    async def kit(self, request: Request) -> Response:
        """Everything a developer (or their AI) needs in one ZIP: the guide, the rules, the prompt, the packer, an example."""
        if not self._dev_ok(request):
            return Response(status_code=404)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for src, name in KIT:
                p = ROOT / src
                if p.is_file():
                    z.writestr(f"yanos-dev-kit/{name}", p.read_bytes())
            if EXAMPLE.is_dir():
                for f in sorted(EXAMPLE.rglob("*")):
                    if f.is_file():
                        z.writestr(f"yanos-dev-kit/example-minesweeper/{f.relative_to(EXAMPLE).as_posix()}", f.read_bytes())
        return Response(buf.getvalue(), media_type="application/zip",
                        headers={"content-disposition": 'attachment; filename="yanos-dev-kit.zip"', "cache-control": "no-store"})

    # --- the owner's side (admin) ------------------------------------------------------------------
    def admin_routes(self) -> list[Route]:
        return [Route("/api/dev-review", self.review_list), Route("/api/dev-review/{id}/zip", self.review_zip),
                Route("/api/dev-review/{id}", self.review_decide, methods=["POST"]),
                Route("/api/users/{tg_id:int}/developer", self.user_developer, methods=["POST"])]

    async def user_developer(self, request: Request) -> Response:
        tg = request.path_params["tg_id"]
        if not self.db.get_user(tg):
            return Response(status_code=404)
        on = bool((await request.json()).get("on"))
        self.set_dev(tg, on, request.state.user["tg_id"])
        self.db.audit(request.state.user["tg_id"], "developer_on" if on else "developer_off", str(tg))
        await self._tell(tg, "dev.tg_granted" if on else "dev.tg_revoked")
        return JSONResponse({"ok": True, "developer": on})

    async def review_list(self, request: Request) -> Response:
        names = {}

        def name(tg):
            if tg not in names:
                u = self.db.get_user(tg) or {}
                names[tg] = " ".join(x for x in (u.get("first_name"), u.get("last_name")) if x) or (u.get("username") and "@" + u["username"]) or str(tg)
            return names[tg]
        out = [{**{k: s[k] for k in ("id", "tg_id", "app_id", "title", "size", "files", "status", "note", "created", "reviewed", "result_app")},
                "manifest": s["manifest"], "who": name(s["tg_id"])} for s in self.submissions(limit=150)]
        return JSONResponse({"submissions": out, "developers": [{"tg_id": t, "name": name(t)} for t in self.developers()]})

    async def review_zip(self, request: Request) -> Response:
        s = self.submission(request.path_params["id"])
        p = self.dir / f"{request.path_params['id']}.zip"
        if not s or not p.is_file():
            return Response(status_code=404)
        safe = "".join(c for c in s["title"] if c.isalnum() or c in " -_")[:40] or "app"
        return FileResponse(p, media_type="application/zip", filename=f"{safe}.zip", headers={"cache-control": "no-store"})

    async def review_decide(self, request: Request) -> Response:
        b = await request.json()
        out, code = await self.decide(request.path_params["id"], b.get("decision"), str(b.get("note") or ""), request.state.user["tg_id"])
        return JSONResponse(out, status_code=code) if code != 404 else Response(status_code=404)

    async def decide(self, sid: str, decision, note: str, owner: int) -> tuple[dict, int]:
        """Publish or send back one submission: from the admin panel or from the buttons in the owner's bot chat."""
        s = self.submission(sid)
        if not s or s["status"] != "pending":
            return {"error": "gone"}, 404
        note, now = note.strip()[:1000], int(time.time())
        if decision == "reject":
            self.db._q("UPDATE dev_submissions SET status='rejected', note=?, reviewed=? WHERE id=?", (note, now, s["id"]))
            (self.dir / f"{s['id']}.zip").unlink(missing_ok=True)
            self.db.audit(owner, "dev_reject", s["id"])
            self.notices.add(s["tg_id"], "dev_review", {"app": s["title"], "ok": 0}, "/#/dev")
            await self._tell(s["tg_id"], "dev.tg_rejected", app=s["title"], note=note or "—")
            return {"ok": True}, 200
        if decision != "approve":
            return {"error": "bad_input"}, 400
        if s["app_id"] and not any(a["id"] == s["app_id"] for a in self.my_apps(s["tg_id"])):
            return {"error": "not_yours"}, 409
        p = self.dir / f"{s['id']}.zip"
        if not p.is_file():
            return {"error": "gone"}, 410
        try:
            info = StaticApps(self.cfg, self.db).install(p.read_bytes(), s["app_id"] or None)
        except AppError as e:
            return {"error": str(e)}, 400
        data = {k: v for k, v in info.items() if k != "id"}
        data["dev"] = s["tg_id"]                                   # whose app it is: only they send its updates
        self.db.put_custom_app(info["id"], data)
        if not s["app_id"]:
            self.db.set_access(info["id"], [("user", s["tg_id"])])  # a new app: first only for its developer
        self.db._q("UPDATE dev_submissions SET status='approved', note=?, reviewed=?, result_app=? WHERE id=?", (note, now, info["id"], s["id"]))
        p.unlink(missing_ok=True)
        self.db.audit(owner, "dev_approve", s["id"], info["id"])
        self.notices.add(s["tg_id"], "dev_review", {"app": s["title"], "ok": 1}, "/#/dev")
        await self._tell(s["tg_id"], "dev.tg_approved", app=s["title"], note=note or "—")
        return {"ok": True, "app": info["id"], "url": info["url"]}, 200

    async def _tell(self, tg: int, key: str, **kw) -> None:
        user = self.db.get_user(tg)
        if not user or not self.bot.enabled:
            return
        lang = i18n.user_lang(user)
        try:
            await self.bot.notify_user(tg, i18n.t(key, lang, **{k: esc(str(v)) for k, v in kw.items()}), url="/#/dev",
                                       reply_markup=self.bot.open_button(lang))
        except Exception:  # noqa: BLE001
            pass
