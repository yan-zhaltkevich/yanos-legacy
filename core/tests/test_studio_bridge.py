"""Studio bridge: tokens for the extension and agents, projects and assets by token, jobs the extension carries out."""
import json
import re
import shutil
import subprocess
import threading
import time
import zipfile
import io
from pathlib import Path

import pytest

from test_launcher import APP, FRIEND, OTHER, OWNER, login, yan  # noqa: F401 — fixtures
from yanos_core import studio_bridge

ROOT = Path(__file__).resolve().parents[2]


def setup(app, c, who=FRIEND):
    app.db.set_access("studio", [("all", 0)])
    app.db.set_access("drive", [("all", 0)])
    h = login(app, who)
    app.bot.enabled = True

    async def fake_upload(chat_id, kind, name, content, mime):
        return {"document": {"file_id": f"F-{name}", "file_unique_id": f"U-{name}", "file_size": len(content), "mime_type": mime}}
    app.bot.upload = fake_upload
    return h


def tokens(app, c, h):
    ext = c.post("/api/studio/tokens", headers=h, json={"kind": "ext", "name": "Chrome"}).json()["token"]
    agent = c.post("/api/studio/tokens", headers=h, json={"kind": "agent", "name": "Claude"}).json()["token"]
    return {"authorization": f"Bearer {ext}"}, {"authorization": f"Bearer {agent}"}


def test_tokens_are_made_listed_and_revoked(yan):
    app, c = yan
    h = setup(app, c)
    assert c.post("/api/studio/tokens", headers=h, json={"kind": "root"}).status_code == 400
    r = c.post("/api/studio/tokens", headers=h, json={"kind": "agent", "name": "Claude"}).json()
    assert r["token"].startswith("ys_") and r["url"] == f"https://{APP}"
    auth = {"authorization": f"Bearer {r['token']}"}
    assert c.get("/api/studio/v1/me", headers=auth).json()["kind"] == "agent"
    assert r["token"] not in json.dumps(c.get("/api/studio/tokens", headers=h).json())        # only hashes are kept
    assert c.get("/api/studio/v1/me", headers={"authorization": "Bearer ys_nope"}).status_code == 401
    assert c.get("/api/studio/v1/me").status_code == 401
    c.delete(f"/api/studio/tokens/{r['id']}", headers=h)
    assert c.get("/api/studio/v1/me", headers=auth).status_code == 401
    # someone not approved gets nothing
    assert c.post("/api/studio/tokens", headers=login(app, OTHER, status="pending"), json={"kind": "agent"}).status_code == 401


def test_agent_works_with_projects_and_assets(yan):
    app, c = yan
    h = setup(app, c)
    _, ag = tokens(app, c, h)
    p = c.post("/api/studio/v1/projects", headers=ag, json={"name": "Dungeon", "style": "dark painterly", "kind": "mobile"}).json()
    assert c.post("/api/studio/v1/projects", headers=ag, json={"name": "Dungeon"}).json()["id"] == p["id"]   # same name, same project
    # the Studio page sees the same project (same docs)
    assert [x["name"] for x in c.get("/api/docs/studio/projects", headers=h).json()["items"]] == ["Dungeon"]
    up = c.post(f"/api/studio/v1/projects/{p['id']}/assets?name=hero.png&template=character&prompt=a%20knight",
                headers={**ag, "content-type": "image/png"}, content=b"\x89PNG....")
    f = up.json()
    assert up.status_code == 200 and f["folder"] == "Studio/Dungeon"
    items = c.get(f"/api/studio/v1/projects/Dungeon/assets", headers=ag).json()["items"]     # by name works too
    assert items[0]["name"] == "hero.png" and items[0]["template"] == "character" and items[0]["status"] == "new"
    assert c.patch(f"/api/studio/v1/assets/{f['id']}", headers=ag, json={"status": "ok"}).json()["status"] == "ok"
    # a file outside Studio/ is not reachable by token
    other = c.post("/api/files?kind=drive&name=passport.jpg", headers={**h, "content-type": "image/jpeg"}, content=b"x").json()
    assert c.get(f"/api/studio/v1/files/{other['id']}", headers=ag).status_code == 404
    assert c.delete(f"/api/studio/v1/files/{other['id']}", headers=ag).status_code == 404
    assert c.delete(f"/api/studio/v1/files/{f['id']}", headers=ag).json()["ok"]
    assert c.get(f"/api/studio/v1/projects/{p['id']}/assets", headers=ag).json()["items"] == []
    # nobody else's projects
    _, ag2 = tokens(app, c, setup(app, c, OTHER))
    assert c.get(f"/api/studio/v1/projects/{p['id']}/assets", headers=ag2).status_code == 404


def test_job_goes_from_agent_through_extension(yan):
    app, c = yan
    h = setup(app, c)
    ext, ag = tokens(app, c, h)
    p = c.post("/api/studio/v1/projects", headers=ag, json={"name": "Gems", "style": "glossy", "palette": "pastel"}).json()
    assert c.post("/api/studio/v1/jobs", headers=ag, json={"project": p["id"], "provider": "midjourney", "prompt": "x"}).status_code == 400
    j = c.post("/api/studio/v1/jobs", headers=ag, json={"project": p["id"], "template": "piece", "subject": "a ruby", "name": "ruby"}).json()
    assert j["status"] == "queued" and "a match-3 game piece: a ruby" in j["prompt"] and "Art style: glossy" in j["prompt"]
    # an agent token cannot take work meant for the extension
    assert c.get("/api/studio/v1/bridge/next?wait=0", headers=ag).status_code == 401
    got = c.get("/api/studio/v1/bridge/next?wait=0&providers=chatgpt", headers=ext).json()
    assert got["job"] is None                                             # the job is for Gemini
    got = c.get("/api/studio/v1/bridge/next?wait=0", headers=ext).json()
    assert got["job"]["id"] == j["id"] and got["job"]["status"] == "running" and got["project"]["name"] == "Gems"
    assert c.get("/api/studio/bridge", headers=h).json()["extension"] is True
    assert c.post(f"/api/studio/v1/bridge/jobs/{j['id']}/file", headers={**ext, "content-type": "text/html"}, content=b"<x>").status_code == 415
    f = c.post(f"/api/studio/v1/bridge/jobs/{j['id']}/file", headers={**ext, "content-type": "image/png"}, content=b"\x89PNG1").json()
    f2 = c.post(f"/api/studio/v1/bridge/jobs/{j['id']}/file", headers={**ext, "content-type": "image/png"}, content=b"\x89PNG2").json()
    assert f["name"] == "ruby.png" and f2["name"] == "ruby-2.png"
    done = c.post(f"/api/studio/v1/bridge/jobs/{j['id']}/done", headers=ext, json={}).json()
    assert done["status"] == "done" and done["files"] == [f["id"], f2["id"]]
    assert c.get(f"/api/studio/v1/jobs/{j['id']}", headers=ag).json()["status"] == "done"
    assets = c.get(f"/api/studio/v1/projects/{p['id']}/assets", headers=ag).json()["items"]
    assert {a["job"] for a in assets} == {j["id"]} and all(a["template"] == "piece" for a in assets)
    # a job that got nothing fails; a finished job takes no more files
    j2 = c.post("/api/studio/v1/jobs", headers=ag, json={"project": p["id"], "prompt": "anything"}).json()
    c.get("/api/studio/v1/bridge/next?wait=0", headers=ext)
    assert c.post(f"/api/studio/v1/bridge/jobs/{j2['id']}/done", headers=ext, json={}).json()["error"] == "no_result"
    assert c.post(f"/api/studio/v1/bridge/jobs/{j2['id']}/file", headers={**ext, "content-type": "image/png"}, content=b"x").status_code == 404


def test_long_poll_wakes_when_a_job_arrives(yan):
    app, c = yan
    h = setup(app, c)
    ext, ag = tokens(app, c, h)
    p = c.post("/api/studio/v1/projects", headers=ag, json={"name": "P"}).json()
    out = {}

    def poll():
        t0 = time.monotonic()
        out["job"] = c.get("/api/studio/v1/bridge/next?wait=10", headers=ext).json()["job"]
        out["took"] = time.monotonic() - t0
    th = threading.Thread(target=poll)
    th.start()
    time.sleep(0.5)
    c.post("/api/studio/jobs", headers=h, json={"project": p["id"], "prompt": "a sword"})     # queued from the Studio page
    th.join(12)
    assert out["job"]["prompt"] == "a sword" and out["took"] < 9           # woken by the new job, not by the 10 s timeout


def test_stuck_job_times_out(yan):
    app, c = yan
    h = setup(app, c)
    ext, ag = tokens(app, c, h)
    p = c.post("/api/studio/v1/projects", headers=ag, json={"name": "P"}).json()
    j = c.post("/api/studio/v1/jobs", headers=ag, json={"project": p["id"], "prompt": "x"}).json()
    c.get("/api/studio/v1/bridge/next?wait=0", headers=ext)
    doc = json.loads(app.db.doc("studio", FRIEND, "jobs", j["id"])["data"])
    doc["started"] -= studio_bridge.JOB_TIMEOUT + 1
    app.db.put_doc("studio", FRIEND, "jobs", j["id"], json.dumps(doc))
    assert c.get(f"/api/studio/v1/jobs/{j['id']}", headers=ag).json()["error"] == "timeout"


def test_send_by_hand_and_downloads(yan):
    app, c = yan
    h = setup(app, c)
    ext, ag = tokens(app, c, h)
    p = c.post("/api/studio/v1/projects", headers=ag, json={"name": "P"}).json()
    f = c.post(f"/api/studio/v1/bridge/send?project={p['id']}&name=cat.png&site=gemini", headers={**ext, "content-type": "image/png"}, content=b"x").json()
    assert f["folder"] == "Studio/P"
    z = c.get("/api/studio/extension.zip", headers=h)
    assert z.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(z.content)).namelist()
    manifest = json.loads(zipfile.ZipFile(io.BytesIO(z.content)).read("studio-extension/manifest.json"))
    assert "studio-extension/background.js" in names and f"https://{APP}/*" in manifest["host_permissions"]
    assert b"__YANOS_ORIGIN__" not in z.content
    kit = c.get("/studio-kit/kit.zip")                           # public: no secrets inside
    assert kit.status_code == 200 and "studio-kit/mcp/server.mjs" in zipfile.ZipFile(io.BytesIO(kit.content)).namelist()
    sh = c.get("/studio-kit/install.sh").text
    assert f"https://{APP}" in sh and not re.search(r"ys_[A-Za-z0-9_-]{20,}", sh)
    assert c.get("/studio-kit/../../etc/passwd").status_code == 404
    assert "tools" in c.get("/api/studio/v1/kit", headers=ag).json()


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_python_and_js_templates_match():
    js = ROOT / "core/yanos_core/web/launcher/apps/studio.js"
    code = r"""
const fs = require('fs'); const window = {Yan: {T: (k) => k, esc: (s) => s, docs: () => ({}), apps: {}}};
new Function('window', 'screen', fs.readFileSync(process.argv[1], 'utf8'))(window, {availWidth: 1000, availHeight: 800});
const I = window.YanStudioInternals;
const p = {style: 'glossy', palette: 'pastel', kind: 'mobile', size: 512};
console.log(JSON.stringify({t: I.TEMPLATES, prompts: Object.keys(I.TEMPLATES).map((k) => I.buildPrompt(p, k, 'a ruby', {count: 4}))}));
"""
    out = json.loads(subprocess.run(["node", "-e", code, str(js)], capture_output=True, text=True, check=True).stdout)
    assert out["t"] == studio_bridge.TEMPLATES
    p = {"style": "glossy", "palette": "pastel", "kind": "mobile", "size": 512}
    assert out["prompts"] == [studio_bridge.build_prompt(p, k, "a ruby", 4) for k in studio_bridge.TEMPLATES]
