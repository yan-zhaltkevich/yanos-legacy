"""Public downloads of the owner's Android apps at yanos.<domain>/android/ (the "Other products" block of site/).

The APKs are not in git: tools/android/publish.sh builds and signs them on the owner's machine and copies them to
<data_dir>/android/<app>/ on the Pi, next to latest.json:
    {"versionCode": 5, "versionName": "1.4", "file": "launcher-1.4.apk", "sha256": "...", "changes": "..."}
Served, read-only and without login:
    /android/<app>/latest.json   what the app itself asks when checking for updates
    /android/<app>.apk           the newest build, as a download
    /android/<app>/history.json  the last releases (version, date, what changed)

Uploads (the YanOS Android client is built by GitHub Actions or on a developer's machine, never on the Pi):
    POST /android/<app>/upload   body = the APK; Authorization: Bearer <release token of this app>;
                                 headers X-Version-Code, X-Version-Name, X-Changes (URL-encoded UTF-8)
The owner creates the token in the admin (POST /api/release-token/<app>); only its hash is kept. A release must
raise versionCode. The owner hears about every release in Telegram.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import time
import zipfile
from pathlib import Path
from urllib.parse import unquote

from starlette.responses import FileResponse, Response

APPS = ("launcher", "weather", "client")
TITLES = {"launcher": "AOSP Launcher MDL", "weather": "Ligo6 Weather", "client": "YanOS for Android"}
MAX_APK = 95 * 1024 * 1024        # Cloudflare passes at most 100 MB per request
KEEP = 5
APK_TYPE = "application/vnd.android.package-archive"
_PATH = re.compile(r"^/android/([a-z0-9-]+)(/latest\.json|/history\.json|\.apk)$")
_UPLOAD = re.compile(r"^/android/([a-z0-9-]+)/upload$")
_FILE = re.compile(r"^[\w.-]+\.apk$")
HEADERS = {"x-content-type-options": "nosniff", "access-control-allow-origin": "*"}


def latest(root: Path, app: str) -> dict | None:
    if app not in APPS:
        return None
    try:
        info = json.loads((root / app / "latest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(info, dict) or not isinstance(info.get("versionCode"), int):
        return None
    f = info.get("file")
    if not isinstance(f, str) or not _FILE.match(f) or not (root / app / f).is_file():
        return None
    return info


def handles(path: str) -> bool:
    return path.startswith("/android/")


def history(root: Path, app: str) -> list:
    try:
        h = json.loads((root / app / "history.json").read_text(encoding="utf-8"))
        return h if isinstance(h, list) else []
    except (OSError, ValueError):
        return []


async def serve(scope, receive, send, root: Path, db=None, notify=None) -> None:
    up = _UPLOAD.match(scope.get("path", ""))
    if up and scope["method"] == "POST":
        return await upload(scope, receive, send, root, up.group(1), db, notify)
    if scope["method"] not in ("GET", "HEAD"):
        return await Response(status_code=405, headers=HEADERS)(scope, receive, send)
    m = _PATH.match(scope.get("path", ""))
    info = latest(root, m.group(1)) if m else None
    if info is None:
        return await Response("Not found", status_code=404, headers=HEADERS)(scope, receive, send)
    app, kind = m.group(1), m.group(2)
    if kind == "/history.json":
        return await Response(json.dumps(history(root, app), ensure_ascii=False), media_type="application/json; charset=utf-8",
                              headers={**HEADERS, "cache-control": "no-cache"})(scope, receive, send)
    if kind == "/latest.json":
        public = {k: info[k] for k in ("versionCode", "versionName", "sha256", "changes", "changes_i18n") if k in info}
        body = json.dumps(public, ensure_ascii=False)
        return await Response(body, media_type="application/json; charset=utf-8",
                              headers={**HEADERS, "cache-control": "no-cache"})(scope, receive, send)
    resp = FileResponse(root / app / info["file"], media_type=APK_TYPE, filename=info["file"],
                        headers={**HEADERS, "cache-control": "no-cache"})
    await resp(scope, receive, send)


def _header(scope, name: str) -> str:
    for k, v in scope.get("headers", []):
        if k.decode("latin-1").lower() == name:
            return v.decode("latin-1")
    return ""


def token_key(app: str) -> str:
    return f"release_token:{app}"


async def upload(scope, receive, send, root: Path, app: str, db, notify) -> None:
    def reply(status: int, body: dict):
        return Response(json.dumps(body), status_code=status, media_type="application/json", headers=HEADERS)
    if app not in APPS or db is None:
        return await reply(404, {"error": "not_found"})(scope, receive, send)
    from .security import hash_token
    import secrets
    want = db.kv_get(token_key(app))
    auth = _header(scope, "authorization")
    given = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if not want or not given or not secrets.compare_digest(want, hash_token(given)):
        return await reply(403, {"error": "bad_token"})(scope, receive, send)
    try:
        code, name = int(_header(scope, "x-version-code")), _header(scope, "x-version-name").strip()
    except ValueError:
        return await reply(400, {"error": "version_code"})(scope, receive, send)
    if not re.fullmatch(r"[\w.+-]{1,40}", name or ""):
        return await reply(400, {"error": "version_name"})(scope, receive, send)
    changes = unquote(_header(scope, "x-changes"))[:2000]
    try:     # the same notes in other languages: {"en": "...", "pl": "...", "ru": "...", "uk": "..."}
        i18n_raw = json.loads(unquote(_header(scope, "x-changes-i18n")) or "{}")
        changes_i18n = {k: str(v)[:2000] for k, v in i18n_raw.items() if isinstance(k, str) and re.fullmatch(r"[a-z]{2}", k)} if isinstance(i18n_raw, dict) else {}
    except ValueError:
        changes_i18n = {}
    body, more = bytearray(), True
    while more:
        msg = await receive()
        body += msg.get("body", b"")
        more = msg.get("more_body", False)
        if len(body) > MAX_APK:
            return await reply(413, {"error": "too_large"})(scope, receive, send)
    try:
        names = set(zipfile.ZipFile(io.BytesIO(bytes(body))).namelist())
    except zipfile.BadZipFile:
        names = set()
    if "AndroidManifest.xml" not in names or not any(n.startswith("classes") and n.endswith(".dex") for n in names):
        return await reply(400, {"error": "not_an_apk"})(scope, receive, send)
    cur = latest(root, app)
    if cur and code <= cur["versionCode"]:
        return await reply(409, {"error": "version_not_higher", "current": cur["versionCode"]})(scope, receive, send)
    d = root / app
    d.mkdir(parents=True, exist_ok=True)
    file = f"{app}-{name}.apk"
    sha = hashlib.sha256(body).hexdigest()
    tmp = d / (file + ".part")
    import asyncio
    await asyncio.to_thread(tmp.write_bytes, bytes(body))      # tens of MB on an SD card: off the event loop
    os.replace(tmp, d / file)
    info = {"versionCode": code, "versionName": name, "file": file, "sha256": sha, "changes": changes,
            "changes_i18n": changes_i18n, "size": len(body), "ts": int(time.time())}
    h = [info] + [x for x in history(root, app) if x.get("versionCode") != code]
    for old in h[KEEP:]:
        f = old.get("file")
        if isinstance(f, str) and _FILE.match(f) and f != file:
            (d / f).unlink(missing_ok=True)
    (d / "history.json.part").write_text(json.dumps(h[:KEEP], ensure_ascii=False), encoding="utf-8")
    os.replace(d / "history.json.part", d / "history.json")
    (d / "latest.json.part").write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")
    os.replace(d / "latest.json.part", d / "latest.json")        # last: nobody sees a version without its file
    db.audit(0, "android_release", app, f"{name} ({code})")
    if notify:
        from .fmt import esc
        text = f"📦 <b>{esc(TITLES.get(app, app))} {esc(name)}</b> (build {code})"
        if changes:
            text += "\n\n" + esc(changes)
        text += f"\n\nhttps://{_header(scope, 'host')}/android/{app}.apk"
        await notify(text)
    await reply(200, {"ok": True, **info})(scope, receive, send)
