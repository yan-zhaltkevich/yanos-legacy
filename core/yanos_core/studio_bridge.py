"""Studio bridge: the browser extension and AI agents work with Studio projects by token.

Who talks to whom:
* the Studio page (browser session) makes tokens, queues jobs and shows what happens;
* the YanOS Studio extension (tools/studio-extension/, token kind "ext") runs in the person's own Chrome, where they
  are signed in to Gemini / ChatGPT: it takes queued jobs (`/v1/bridge/next`), types the prompt on the site, and sends
  the pictures back (`/v1/bridge/jobs/{id}/file`). It also sends pictures by hand ("→ YanOS" on the site);
* an AI agent (Claude Code with the yanos-studio MCP server from tools/studio-kit/, token kind "agent") lists and
  creates projects, queues jobs and waits for them, downloads and uploads assets.

Nothing here is a scraper of Google or OpenAI: the person's own browser does the work on the sites they use.
Data lives where the Studio page keeps it: docs studio/projects, studio/assets, studio/jobs, studio/log; files on
Drive in "Studio/<project>". Tokens: kv `studio_tok:<hash>` -> owner and kind (only hashes are stored).
"""
from __future__ import annotations

import asyncio
import io
import json
import re
import secrets
import time
import zipfile
from pathlib import Path

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .apps import can_use
from .files import file_row_from_message, file_view
from .security import hash_token

ROOT = Path(__file__).resolve().parents[2]
EXTENSION_DIR = ROOT / "tools" / "studio-extension"
KIT_DIR = ROOT / "tools" / "studio-kit"
KINDS = ("ext", "agent")
PROVIDERS = ("gemini", "chatgpt")
TOKENS_PER_USER = 20
JOB_TIMEOUT = 360               # seconds a job may stay "running" (image generation takes up to a few minutes)
QUEUED_MAX = 30
JOBS_KEPT = 200
FILE_LIMIT = 20 * 1024 * 1024
ONLINE = 45                     # the extension asks for work at least this often while Chrome is open
SEND_TYPES = ("image/", "audio/", "video/", "model/", "application/octet-stream")

# The same templates as studio.js (tests keep the two in step): how each kind of asset is asked for.
TEMPLATES = {
    "tile": {"size": 512, "ask": "a seamless tileable square texture of {subject}, top-down, even lighting, no shadows, edges match perfectly"},
    "sprite": {"size": 512, "ask": "a single game sprite of {subject}, centered, full object visible, on a plain transparent (or pure white) background, no text"},
    "icon": {"size": 256, "ask": "a mobile game icon of {subject}, bold readable silhouette, centered, rounded square, no text"},
    "piece": {"size": 256, "ask": "a match-3 game piece: {subject}, glossy, centered, same size and perspective as the rest of the set, transparent background"},
    "background": {"size": 1024, "dims": "1080x1920 (9:16)", "ask": "a portrait mobile game background of {subject}, 9:16, calm area in the middle for the board, no characters, no text"},
    "ui": {"size": 512, "ask": "a mobile game UI element: {subject}, clean edges, centered, transparent background, no text"},
    "character": {"size": 1024, "ask": "a game character: {subject}, full body, front view, consistent proportions, transparent background"},
    "set": {"size": 1024, "ask": "a sprite sheet grid of {count} game items: {subject}, same style, evenly spaced, transparent background"},
    "turnaround": {"size": 1024, "dims": "2048x1024 (2:1)", "ask": "a model reference sheet of {subject}: front, side and back views side by side, neutral A-pose, even flat lighting, plain white background, no text, for building a 3D model"},
    "texture": {"size": 1024, "ask": "a seamless tileable PBR base colour texture of {subject}, flat even lighting, no shadows or highlights baked in, edges match perfectly"},
    "item": {"size": 512, "ask": "an inventory icon of {subject} for an action RPG, centered, readable at small size, dark transparent background, no text"},
    "skill": {"size": 256, "ask": "a skill icon: {subject}, square, strong silhouette, glowing accents, no text"},
    "concept": {"size": 1024, "dims": "1920x1080 (16:9)", "ask": "concept art of {subject}, a game location seen from an isometric three-quarter view, strong composition and lighting, no text"},
    "free": {"size": 1024, "ask": "{subject}"},
}


def build_prompt(p: dict | None, template: str, subject: str, count: int = 6, size: int | None = None) -> str:
    """The prompt the generator gets: the template, the subject, then the project's style and palette."""
    p = p or {}
    t = TEMPLATES.get(template) or TEMPLATES["free"]
    s = t["ask"].replace("{subject}", subject.strip()).replace("{count}", str(count))
    if p.get("style"):
        s += f". Art style: {p['style']}"
    if p.get("palette"):
        s += f". Colour palette: {p['palette']}"
    side = size or p.get("size") or t["size"]
    s += f". {t.get('dims') or f'{side}x{side}'} px"
    if p.get("kind") == "mobile":
        s += ". Made for a mobile game: clear at small size"
    return s


def _safe_name(name: str, default: str = "file") -> str:
    return re.sub(r"[\x00-\x1f/\\]", "_", str(name or ""))[:120].strip() or default


def zip_dir(src: Path, patch=None, skip=(), extra: dict | None = None) -> bytes:
    """A folder as a ZIP; `patch(relative_path, bytes) -> bytes` can change a file on the way; `extra` adds files."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for rel, f in (extra or {}).items():
            z.writestr(f"{src.name}/{rel}", Path(f).read_bytes())
        for f in sorted(src.rglob("*")):
            rel = f.relative_to(src).as_posix()
            if not f.is_file() or any(part.startswith(".") or part in ("node_modules", "__pycache__") for part in f.relative_to(src).parts) \
                    or any(rel.startswith(s) for s in skip):
                continue
            data = f.read_bytes()
            z.writestr(f"{src.name}/{rel}", patch(rel, data) if patch else data)
    return buf.getvalue()


class StudioBridge:
    def __init__(self, launcher):
        self.L, self.db = launcher, launcher.db
        self.wake: dict[int, asyncio.Event] = {}
        self.ext_seen: dict[int, float] = {}           # uid -> when the extension last asked for work
        self.agent_seen: dict[int, float] = {}

    # ---- routes ---------------------------------------------------------------------------------------
    def routes(self, guard) -> list[Route]:
        page = [
            Route("/api/studio/tokens", guard(self.tokens)),
            Route("/api/studio/tokens", guard(self.token_create), methods=["POST"]),
            Route("/api/studio/tokens/{id}", guard(self.token_delete), methods=["DELETE"]),
            Route("/api/studio/bridge", guard(self.bridge_status)),
            Route("/api/studio/jobs", guard(self.page_job_create), methods=["POST"]),
            Route("/api/studio/extension.zip", guard(self.extension_zip)),
        ]
        tok = [
            ("/me", self.v_me, "GET", KINDS), ("/templates", self.v_templates, "GET", KINDS), ("/kit", self.v_kit, "GET", KINDS),
            ("/projects", self.v_projects, "GET", KINDS), ("/projects", self.v_project_create, "POST", KINDS),
            ("/projects/{pid}", self.v_project_update, "PUT", KINDS),
            ("/projects/{pid}/assets", self.v_assets, "GET", KINDS), ("/projects/{pid}/assets", self.v_asset_upload, "POST", KINDS),
            ("/projects/{pid}/log", self.v_log, "POST", KINDS),
            ("/assets/{id}", self.v_asset_update, "PATCH", KINDS),
            ("/files/{id}", self.v_file, "GET", KINDS), ("/files/{id}", self.v_file_delete, "DELETE", KINDS),
            ("/jobs", self.v_jobs, "GET", KINDS), ("/jobs", self.v_job_create, "POST", KINDS), ("/jobs/{id}", self.v_job, "GET", KINDS),
            ("/bridge/next", self.v_next, "GET", ("ext",)), ("/bridge/jobs/{id}/file", self.v_job_file, "POST", ("ext",)),
            ("/bridge/jobs/{id}/done", self.v_job_done, "POST", ("ext",)), ("/bridge/send", self.v_send, "POST", ("ext",)),
        ]
        return page + [Route(f"/api/studio/v1{p}", self._tok(h, kinds), methods=[m]) for p, h, m, kinds in tok]

    def public_routes(self) -> list[Route]:
        """The kit for a computer: no secrets inside, the installer asks for the agent key."""
        return [Route("/studio-kit/{name}", self.kit_file)]

    # ---- tokens -----------------------------------------------------------------------------------------
    def _index(self, uid: int) -> list[dict]:
        try:
            return json.loads(self.db.kv_get(f"studio_toks:{uid}") or "[]")
        except ValueError:
            return []

    def _lookup(self, token: str) -> dict | None:
        if not token.startswith("ys_") or len(token) > 100:
            return None
        raw = self.db.kv_get(f"studio_tok:{hash_token(token)}")
        try:
            return json.loads(raw) if raw else None
        except ValueError:
            return None

    def make_token(self, uid: int, kind: str, name: str) -> tuple[str, dict]:
        token = "ys_" + secrets.token_urlsafe(32)
        rec = {"id": secrets.token_urlsafe(6), "uid": uid, "kind": kind, "name": name[:60], "created": int(time.time())}
        h = hash_token(token)
        self.db.kv_set(f"studio_tok:{h}", json.dumps(rec))
        idx = self._index(uid) + [{**rec, "hash": h}]
        for old in idx[:-TOKENS_PER_USER]:                    # the oldest go when there are too many
            self.db.kv_set(f"studio_tok:{old['hash']}", "")
        self.db.kv_set(f"studio_toks:{uid}", json.dumps(idx[-TOKENS_PER_USER:]))
        return token, rec

    def _tok(self, handler, kinds):
        async def wrapped(request: Request) -> Response:
            auth = request.headers.get("authorization", "")
            rec = self._lookup(auth[7:].strip()) if auth[:7].lower() == "bearer " else None
            if not rec or rec.get("kind") not in kinds:
                return JSONResponse({"error": "token"}, status_code=401)
            uid = rec["uid"]
            owner = uid == self.L.cfg.owner_id
            user = self.db.get_user(uid)
            if not user or not (owner or user["status"] == "approved"):
                return JSONResponse({"error": "token"}, status_code=401)
            if not can_use(self.db, "studio", uid, owner):
                return JSONResponse({"error": "no_studio"}, status_code=403)
            request.state.user = dict(user, status="approved", role="owner") if owner else user
            request.state.owner, request.state.tok = owner, rec
            (self.ext_seen if rec["kind"] == "ext" else self.agent_seen)[uid] = time.time()
            return await handler(request)
        return wrapped

    async def tokens(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        return JSONResponse({"items": [{k: t[k] for k in ("id", "kind", "name", "created")} for t in self._index(uid)]})

    async def token_create(self, request: Request) -> Response:
        if not self.L._app_ok(request, "studio"):
            return Response(status_code=404)
        b = await _json(request)
        kind = str(b.get("kind") or "")
        if kind not in KINDS:
            return JSONResponse({"error": "kind"}, status_code=400)
        token, rec = self.make_token(request.state.user["tg_id"], kind, str(b.get("name") or kind))
        return JSONResponse({"token": token, "id": rec["id"], "kind": kind,
                             "url": f"https://{request.headers.get('host', '')}".rstrip("/")})

    async def token_delete(self, request: Request) -> Response:
        uid, tid = request.state.user["tg_id"], request.path_params["id"]
        idx = self._index(uid)
        for t in idx:
            if t["id"] == tid:
                self.db.kv_set(f"studio_tok:{t['hash']}", "")
        self.db.kv_set(f"studio_toks:{uid}", json.dumps([t for t in idx if t["id"] != tid]))
        return JSONResponse({"ok": True})

    async def bridge_status(self, request: Request) -> Response:
        uid, now = request.state.user["tg_id"], time.time()
        jobs = self._docs(uid, "jobs")
        return JSONResponse({"extension": now - self.ext_seen.get(uid, 0) < ONLINE,
                             "agent": now - self.agent_seen.get(uid, 0) < 600,
                             "queued": sum(j.get("status") == "queued" for j in jobs),
                             "running": sum(j.get("status") == "running" for j in jobs)})

    # ---- docs and files -----------------------------------------------------------------------------------
    def _docs(self, uid: int, coll: str) -> list[dict]:
        out = []
        for r in self.db.docs("studio", uid, coll):
            try:
                out.append({"id": r["id"], **json.loads(r["data"]), "_created": r["created_at"], "_updated": r["updated_at"]})
            except ValueError:
                continue
        return out

    def _put(self, uid: int, coll: str, did: str, data: dict) -> dict:
        clean = {k: v for k, v in data.items() if not k.startswith("_") and k != "id"}
        self.db.put_doc("studio", uid, coll, did, json.dumps(clean))
        return {"id": did, **clean}

    def _project(self, uid: int, pid: str) -> dict | None:
        ps = self._docs(uid, "projects")
        return next((p for p in ps if p["id"] == pid), None) or next((p for p in ps if p.get("name") == pid), None)

    @staticmethod
    def _folder(p: dict) -> str:
        return f"Studio/{p['name']}"

    def _log(self, uid: int, p: dict, action: str, file: str = "") -> None:
        self._put(uid, "log", secrets.token_urlsafe(9), {"project": p["id"], "action": action[:120], "file": file[:120]})

    def _assets(self, uid: int, p: dict) -> list[dict]:
        meta = {m.get("file"): m for m in self._docs(uid, "assets")}
        out = []
        for f in self.db.files(uid, "drive"):
            if f["folder"] != self._folder(p):
                continue
            m = meta.get(f["id"]) or {}
            out.append({**file_view(f), "asset": m.get("id"), "template": m.get("template", ""), "prompt": m.get("prompt", ""),
                        "status": m.get("status", ""), "job": m.get("job", "")})
        return out

    async def _store(self, uid: int, p: dict, name: str, data: bytes, mime: str, extra: dict) -> dict:
        name = _safe_name(name)
        msg = await self.L.bot.upload(uid, "drive", name, data, mime)
        row = file_row_from_message(msg, uid, "drive", name, mime, self._folder(p), stored=bool(self.L.bot.storage_chat))
        if not row:
            raise RuntimeError("telegram")
        self.db.add_file(row)
        self._put(uid, "assets", secrets.token_urlsafe(9), {"project": p["id"], "file": row["id"], "name": name, "status": "new", **extra})
        self._log(uid, p, f"save {extra.get('template') or 'file'}", name)
        return file_view(row)

    async def _body(self, request: Request) -> bytes | None:
        if int(request.headers.get("content-length") or 0) > FILE_LIMIT:
            return None
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > FILE_LIMIT:
                return None
        return bytes(body)

    def _studio_file(self, uid: int, fid: str) -> dict | None:
        f = self.db.file(fid)
        return f if f and f["owner"] == uid and (f["folder"] or "").startswith("Studio/") else None

    # ---- the token API --------------------------------------------------------------------------------------
    async def v_me(self, request: Request) -> Response:
        u, uid = request.state.user, request.state.user["tg_id"]
        return JSONResponse({"name": u.get("first_name") or "", "kind": request.state.tok["kind"],
                             "projects": [{"id": p["id"], "name": p.get("name")} for p in self._docs(uid, "projects")],
                             "extension": time.time() - self.ext_seen.get(uid, 0) < ONLINE})

    async def v_templates(self, request: Request) -> Response:
        return JSONResponse({"templates": TEMPLATES, "providers": list(PROVIDERS)})

    async def v_kit(self, request: Request) -> Response:
        try:
            return JSONResponse(json.loads((KIT_DIR / "toolchain.json").read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return JSONResponse({"error": "no_kit"}, status_code=404)

    async def v_projects(self, request: Request) -> Response:
        return JSONResponse({"items": self._docs(request.state.user["tg_id"], "projects")})

    async def v_project_create(self, request: Request) -> Response:
        uid, b = request.state.user["tg_id"], await _json(request)
        name = _safe_name(b.get("name"), "")[:60]
        if not name:
            return JSONResponse({"error": "name"}, status_code=400)
        old = next((p for p in self._docs(uid, "projects") if p.get("name") == name), None)
        if old:
            return JSONResponse(old)
        p = self._put(uid, "projects", secrets.token_urlsafe(9), {"name": name, **_style(b), "kind": b.get("kind") or "mobile",
                                                                  "size": int(b.get("size") or 512)})
        self._log(uid, p, "open (agent)")
        return JSONResponse(p)

    async def v_project_update(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        p = self._project(uid, request.path_params["pid"])
        if not p:
            return Response(status_code=404)
        b = await _json(request)
        p = self._put(uid, "projects", p["id"], {**p, **_style(b), **({"kind": b["kind"]} if b.get("kind") in ("mobile", "any") else {}),
                                                 **({"size": int(b["size"])} if str(b.get("size", "")).isdigit() else {})})
        self._log(uid, p, "style (agent)", json.dumps(_style(b))[:80])
        return JSONResponse(p)

    async def v_assets(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        p = self._project(uid, request.path_params["pid"])
        return JSONResponse({"project": p, "items": self._assets(uid, p)}) if p else Response(status_code=404)

    async def v_asset_upload(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        p = self._project(uid, request.path_params["pid"])
        if not p:
            return Response(status_code=404)
        data = await self._body(request)
        if data is None:
            return JSONResponse({"error": "too_large"}, status_code=413)
        q = request.query_params
        mime = request.headers.get("content-type", "application/octet-stream")[:100]
        try:
            f = await self._store(uid, p, q.get("name", "file"), data, mime,
                                  {"template": q.get("template", "")[:30], "prompt": q.get("prompt", "")[:2000], "by": request.state.tok["kind"]})
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        return JSONResponse(f)

    async def v_log(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        p = self._project(uid, request.path_params["pid"])
        if not p:
            return Response(status_code=404)
        b = await _json(request)
        self._log(uid, p, str(b.get("action") or "note"), str(b.get("file") or ""))
        return JSONResponse({"ok": True})

    async def v_asset_update(self, request: Request) -> Response:
        uid, fid = request.state.user["tg_id"], request.path_params["id"]
        if not self._studio_file(uid, fid):
            return Response(status_code=404)
        b = await _json(request)
        m = next((a for a in self._docs(uid, "assets") if a.get("file") == fid), None)
        if not m:
            return Response(status_code=404)
        upd = {k: str(b[k])[:2000] for k in ("status", "template", "prompt", "note") if k in b}
        return JSONResponse(self._put(uid, "assets", m["id"], {**m, **upd}))

    async def v_file(self, request: Request) -> Response:
        if not self._studio_file(request.state.user["tg_id"], request.path_params["id"]):
            return Response(status_code=404)
        return await self.L.file_content(request)

    async def v_file_delete(self, request: Request) -> Response:
        uid, fid = request.state.user["tg_id"], request.path_params["id"]
        if not self._studio_file(uid, fid):
            return Response(status_code=404)
        for a in self._docs(uid, "assets"):
            if a.get("file") == fid:
                self.db.delete_doc("studio", uid, "assets", a["id"])
        return await self.L.delete_file(request)

    # ---- jobs: an agent (or the page) asks, the extension does it on the site in the person's browser ----------
    def _expire(self, uid: int) -> None:
        now = time.time()
        for j in self._docs(uid, "jobs"):
            if j.get("status") == "running" and now - j.get("started", now) > JOB_TIMEOUT:
                self._put(uid, "jobs", j["id"], {**j, "status": "failed", "error": "timeout", "finished": int(now)})

    def _new_job(self, uid: int, b: dict, by: str) -> tuple[dict | None, str]:
        p = self._project(uid, str(b.get("project") or ""))
        if not p:
            return None, "project"
        provider = str(b.get("provider") or "gemini")
        if provider not in PROVIDERS:
            return None, "provider"
        template = str(b.get("template") or "free")
        prompt = str(b.get("prompt") or "").strip() or (build_prompt(p, template, str(b.get("subject") or ""), int(b.get("count") or 6))
                                                       if str(b.get("subject") or "").strip() else "")
        if not prompt or len(prompt) > 4000:
            return None, "prompt"
        jobs = self._docs(uid, "jobs")
        if sum(j.get("status") == "queued" for j in jobs) >= QUEUED_MAX:
            return None, "queue_full"
        for old in sorted(jobs, key=lambda j: j.get("created", 0))[:max(0, len(jobs) - JOBS_KEPT)]:
            if old.get("status") in ("done", "failed"):
                self.db.delete_doc("studio", uid, "jobs", old["id"])
        job = self._put(uid, "jobs", secrets.token_urlsafe(9), {
            "project": p["id"], "provider": provider, "prompt": prompt, "template": template if template in TEMPLATES else "free",
            "name": _safe_name(b.get("name") or template, template)[:60], "status": "queued", "files": [], "by": by,
            "created": int(time.time())})
        self._log(uid, p, f"job {provider}", job["name"])
        self.wake.setdefault(uid, asyncio.Event()).set()
        return job, ""

    async def page_job_create(self, request: Request) -> Response:
        if not self.L._app_ok(request, "studio"):
            return Response(status_code=404)
        job, err = self._new_job(request.state.user["tg_id"], await _json(request), "page")
        return JSONResponse(job) if job else JSONResponse({"error": err}, status_code=400)

    async def v_job_create(self, request: Request) -> Response:
        job, err = self._new_job(request.state.user["tg_id"], await _json(request), request.state.tok["kind"])
        return JSONResponse(job) if job else JSONResponse({"error": err}, status_code=400)

    async def v_jobs(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        self._expire(uid)
        jobs = sorted(self._docs(uid, "jobs"), key=lambda j: -j.get("created", 0))[:50]
        return JSONResponse({"items": jobs, "extension": time.time() - self.ext_seen.get(uid, 0) < ONLINE})

    async def v_job(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        self._expire(uid)
        j = next((x for x in self._docs(uid, "jobs") if x["id"] == request.path_params["id"]), None)
        if not j:
            return Response(status_code=404)
        return JSONResponse({**j, "extension": time.time() - self.ext_seen.get(uid, 0) < ONLINE})

    async def v_next(self, request: Request) -> Response:
        """The extension asks for work and waits up to ~20 s (a long poll)."""
        uid = request.state.user["tg_id"]
        wanted = {x for x in request.query_params.get("providers", ",".join(PROVIDERS)).split(",") if x in PROVIDERS}
        try:
            wait = max(0.0, min(25.0, float(request.query_params.get("wait", "20"))))
        except ValueError:
            wait = 20.0
        deadline = time.monotonic() + wait
        ev = self.wake.setdefault(uid, asyncio.Event())
        while True:
            self._expire(uid)
            queued = sorted((j for j in self._docs(uid, "jobs") if j.get("status") == "queued" and j.get("provider") in wanted),
                            key=lambda j: j.get("created", 0))
            if queued:
                j = self._put(uid, "jobs", queued[0]["id"], {**queued[0], "status": "running", "started": int(time.time())})
                p = self._project(uid, j["project"]) or {}
                return JSONResponse({"job": j, "project": {"id": p.get("id"), "name": p.get("name")}})
            left = deadline - time.monotonic()
            if left <= 0:
                return JSONResponse({"job": None})
            ev.clear()
            try:
                await asyncio.wait_for(ev.wait(), timeout=min(left, 3.0))
            except asyncio.TimeoutError:
                pass
            self.ext_seen[uid] = time.time()

    def _running(self, uid: int, jid: str) -> dict | None:
        j = next((x for x in self._docs(uid, "jobs") if x["id"] == jid), None)
        return j if j and j.get("status") == "running" else None

    async def v_job_file(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        j = self._running(uid, request.path_params["id"])
        p = j and self._project(uid, j["project"])
        if not j or not p:
            return Response(status_code=404)
        mime = request.headers.get("content-type", "")[:100]
        if not mime.startswith(SEND_TYPES):
            return JSONResponse({"error": "type"}, status_code=415)
        data = await self._body(request)
        if data is None:
            return JSONResponse({"error": "too_large"}, status_code=413)
        n = len(j.get("files") or []) + 1
        ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(mime.split(";")[0], "")
        name = _safe_name(request.query_params.get("name") or f"{j['name']}{'' if n == 1 else f'-{n}'}{ext}")
        if ext and not re.search(r"\.\w{2,4}$", name):
            name += ext
        try:
            f = await self._store(uid, p, name, data, mime, {"template": j.get("template", ""), "prompt": j.get("prompt", ""), "job": j["id"],
                                                             "by": j.get("provider", "")})
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        j = self._running(uid, j["id"]) or j                     # several pictures can arrive one after another
        self._put(uid, "jobs", j["id"], {**j, "files": (j.get("files") or []) + [f["id"]]})
        return JSONResponse(f)

    async def v_job_done(self, request: Request) -> Response:
        uid = request.state.user["tg_id"]
        j = self._running(uid, request.path_params["id"])
        if not j:
            return Response(status_code=404)
        b = await _json(request)
        err = str(b.get("error") or "")[:300] or ("" if j.get("files") else "no_result")
        j = self._put(uid, "jobs", j["id"], {**j, "status": "failed" if err else "done", "error": err, "finished": int(time.time()),
                                             "answer": str(b.get("text") or "")[:2000]})
        return JSONResponse(j)

    async def v_send(self, request: Request) -> Response:
        """A picture sent by hand from Gemini / ChatGPT ("→ YanOS" under the picture)."""
        uid = request.state.user["tg_id"]
        p = self._project(uid, request.query_params.get("project", ""))
        if not p:
            return Response(status_code=404)
        mime = request.headers.get("content-type", "")[:100]
        if not mime.startswith(SEND_TYPES):
            return JSONResponse({"error": "type"}, status_code=415)
        data = await self._body(request)
        if data is None:
            return JSONResponse({"error": "too_large"}, status_code=413)
        q = request.query_params
        try:
            f = await self._store(uid, p, q.get("name") or f"import-{int(time.time())}.png", data, mime,
                                  {"template": "import", "prompt": q.get("prompt", "")[:2000], "by": q.get("site", "")[:20]})
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        return JSONResponse(f)

    # ---- downloads: the extension (with this YanOS's address inside) and the kit for a computer ---------------
    async def extension_zip(self, request: Request) -> Response:
        if not self.L._app_ok(request, "studio") or not EXTENSION_DIR.is_dir():
            return Response(status_code=404)
        origin = f"https://{request.headers.get('host', '').split(':')[0]}"

        def patch(rel: str, data: bytes) -> bytes:
            return data.replace(b"__YANOS_ORIGIN__", origin.encode()) if rel.endswith((".json", ".js", ".html")) else data
        return Response(zip_dir(EXTENSION_DIR, patch), media_type="application/zip",
                        headers={"content-disposition": 'attachment; filename="yanos-studio-extension.zip"', "cache-control": "no-store"})

    async def kit_file(self, request: Request) -> Response:
        name = request.path_params["name"]
        if name == "kit.zip" and KIT_DIR.is_dir():
            synth = Path(__file__).parent / "web" / "launcher" / "apps" / "studio_synth.js"     # one synth for the page and the kit
            return Response(zip_dir(KIT_DIR, skip=("godot-template/.godot",), extra={"mcp/synth.js": synth}), media_type="application/zip",
                            headers={"content-disposition": 'attachment; filename="yanos-studio-kit.zip"', "cache-control": "no-cache"})
        if name in ("install.sh", "install.ps1", "toolchain.json") and (KIT_DIR / name).is_file():
            origin = f"https://{request.headers.get('host', '').split(':')[0]}"
            body = (KIT_DIR / name).read_bytes().replace(b"__YANOS_ORIGIN__", origin.encode())
            return Response(body, media_type="application/json" if name.endswith(".json") else "text/plain; charset=utf-8",
                            headers={"cache-control": "no-cache"})
        return Response(status_code=404)


def _style(b: dict) -> dict:
    return {k: str(b[k])[:300] for k in ("style", "palette") if k in b}


async def _json(request: Request) -> dict:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}
