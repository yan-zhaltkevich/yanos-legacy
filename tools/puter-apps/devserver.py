"""Try YanOS Edition apps on this computer, with the real YanOS server code (no Telegram, no Pi):

    python tools/puter-apps/devserver.py --zips <dir with the ZIPs from pack.py> [--port 8790]

Then open http://os.yan.localhost:8790/__dev — YanOS itself, signed in as a test person, with the apps on Home — or
one app alone: http://play-<id>.yan.localhost:8790/__dev?lang=ru. Data lives in a temp folder.
"""
from __future__ import annotations

import argparse
import json
import tempfile
import time
import zipfile
from pathlib import Path

import uvicorn
from starlette.responses import RedirectResponse

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "core"))
from yanos_core import staticapps  # noqa: E402
from yanos_core.app import YanOS  # noqa: E402
from yanos_core.config import Config  # noqa: E402

PERSON = 1001


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--zips", required=True)
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--data")
    a = ap.parse_args()
    tmp = Path(a.data or tempfile.mkdtemp(prefix="yanos-dev-"))
    (tmp / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="yan.localhost", admin_host="admin.yan.localhost", owner_id=PERSON, bot_username="dev_bot", data_dir=tmp / "data",
                 projects_file=tmp / "projects.json", projects_root=tmp, ctl_socket=tmp / "none.sock", releases_file=tmp / "r.json",
                 background=False, bot_token="1:dev", master_key=b"d" * 32)
    yan = YanOS(cfg)
    yan.db.touch_user({"id": PERSON, "first_name": "Dev", "language_code": "ru"}, status="approved")
    uploaded = {}

    async def fake_upload(uid, kind, name, data, mime):   # no Telegram here: files stay in memory, the rest is real
        fid = f"dev{len(uploaded)}"
        uploaded[fid] = data
        return {"message_id": 1, "document": {"file_id": fid, "file_unique_id": fid, "file_name": name, "file_size": len(data), "mime_type": mime}}
    yan.bot.upload = fake_upload
    st = staticapps.StaticApps(cfg, yan.db)
    have = {c.get("slug"): c["id"] for c in yan.db.custom_apps()}
    for z in sorted(Path(a.zips).glob("*.zip")):
        info = st.install(z.read_bytes(), have.get(z.stem) or have.get(json.loads(zipfile.ZipFile(z).read("yanos.json")).get("id")))
        yan.db.set_access(info["id"], [("all", 0)])
        data = {k: v for k, v in info.items() if k != "id"}
        data["url"] = f"http://play-{info['slug']}.{cfg.domain}:{a.port}/"       # this computer has no https
        yan.db.put_custom_app(info["id"], data)
        print(f"http://play-{info['slug']}.{cfg.domain}:{a.port}/__dev?lang=ru")

    # this computer speaks http, YanOS expects https: the frame rule and the Origin of requests follow (here only)
    plain_headers = staticapps.headers

    def local_headers(launcher_host, allow_eval=False):
        h = plain_headers(launcher_host, allow_eval)
        h["content-security-policy"] = h["content-security-policy"].replace(f"frame-ancestors https://{launcher_host}",
                                                                            f"frame-ancestors http://{launcher_host}:{a.port}")
        return h
    staticapps.headers = local_headers

    async def app(scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            scope = dict(scope)
            scope["headers"] = [(k, v.replace(b"http://", b"https://").split(b":" + str(a.port).encode())[0] if k == b"origin" else v)
                                for k, v in scope.get("headers", [])]
        if scope["type"] == "http" and scope.get("path") == "/__dev":
            from starlette.requests import Request
            req = Request(scope, receive)
            host = req.headers.get("host", "").split(":")[0]
            if host == yan.browser.host:                  # the owner's browser: a seat straight away
                from yanos_core import browser as B
                r = RedirectResponse("/", status_code=302)
                r.set_cookie(B.COOKIE, B.sign(yan.browser.key, {"u": PERSON, "k": "seat", "l": req.query_params.get("lang", "ru"), "e": int(time.time()) + 36000}),
                             secure=True, httponly=True, samesite="lax", path="/")
                return await r(scope, receive, send)
            if host == cfg.launcher:                      # the YanOS launcher itself: a session for the test person
                from yanos_core.auth import COOKIE
                from yanos_core.security import hash_token, new_token
                token = new_token()
                yan.db.create_session(hash_token(token), PERSON, host, 36000)
                r = RedirectResponse("/", status_code=302)
                r.set_cookie(COOKIE, token, secure=True, httponly=True, samesite="lax", path="/")
                return await r(scope, receive, send)
            info = st.app_for_host(host)
            if not info:
                return await RedirectResponse("/")(scope, receive, send)
            r = RedirectResponse("/", status_code=302)
            r.set_cookie(staticapps.COOKIE, staticapps.sign(cfg.master_key, {"u": PERSON, "a": info["id"], "e": int(time.time()) + 36000}),
                         httponly=True, samesite="lax", path="/")
            lang = req.query_params.get("lang")
            if lang in staticapps.LANGS:
                r.set_cookie("yanos_lang", lang, samesite="lax", path="/")
            return await r(scope, receive, send)
        async def local_send(msg):                         # the launcher may frame the apps on http here
            if msg["type"] == "http.response.start":
                msg = {**msg, "headers": [(k, v.replace(b"frame-src https:", b"frame-src https: http://*.yan.localhost:" + str(a.port).encode()))
                                          if k.lower() == b"content-security-policy" else (k, v) for k, v in msg.get("headers", [])]}
            await send(msg)
        return await yan(scope, receive, local_send)
    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
