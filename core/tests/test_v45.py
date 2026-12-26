"""YanOS Edition apps (made for Puter): puter.js keeps their data and files on the app's own address (staticapps.AppData),
the language comes along with the ticket, the credits travel from yanos.json to the store, the intro sound is a setting."""
import io
import json
import zipfile

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)

HOST = "play-tasks.example.test"


def _zip(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def _install(app):
    from yanos_core.staticapps import StaticApps
    manifest = {"id": "tasks", "title": {"en": "Tasks", "ru": "Задачи"}, "category": "productivity", "needs": "desktop",
                "credits": {"edition": "YanOS Edition", "by": "Puter Technologies Inc.", "license": "MIT",
                            "source": "https://github.com/HeyPuter/everything/tree/main/src/tasks", "license_url": "javascript:alert(1)",
                            "source_zip": "source.zip"}}
    return StaticApps(app.cfg, app.db).install(_zip({"index.html": "<h1>Tasks</h1>", "yanos.json": json.dumps(manifest)}))


def _seat(app, c, uid, lang=None):
    app.db.set_access("x.tasks", [("all", 0)])
    t = c.post("/api/sdk/x.tasks/ticket", headers=login(app, uid), json={"lang": lang} if lang else {}).json()["t"]
    r = c.get(f"/?t={t}", headers={"host": HOST}, follow_redirects=False)
    assert r.status_code == 302
    cookie = f"yanos_play={r.cookies['yanos_play']}"
    c.cookies.clear()
    return {"host": HOST, "cookie": cookie, "x-yanos-app": "1"}, r


def test_credits_and_language(yan):
    app, c = yan
    info = _install(app)
    assert info["credits"]["license"] == "MIT" and info["credits"]["source"].startswith("https://github.com/")
    assert "license_url" not in info["credits"]                     # only https links get through
    hdr, r = _seat(app, c, A, lang="ru")
    assert r.cookies.get("yanos_lang") == "ru"
    apps = {a["id"]: a for a in c.get("/api/apps", headers=login(app, A)).json()["apps"]}
    assert apps["x.tasks"]["credits"]["edition"] == "YanOS Edition" and apps["x.tasks"]["needs"] == "desktop"
    store = {a["id"]: a for a in c.get("/api/store", headers=login(app, A)).json()["apps"]}
    assert store["x.tasks"]["credits"]["by"] == "Puter Technologies Inc."
    _, r = _seat(app, c, A, lang="xx")
    assert "yanos_lang" not in r.cookies
    assert "puter" in c.get("/_yanos/puter.js", headers={"host": HOST}).text


def test_kv_per_person_and_guarded(yan):
    app, c = yan
    _install(app)
    ha, _ = _seat(app, c, A)
    hb, _ = _seat(app, c, B)
    assert c.get("/_yanos/app/me", headers=ha).json()["uuid"] != c.get("/_yanos/app/me", headers=hb).json()["uuid"]
    assert str(A) not in c.get("/_yanos/app/me", headers=ha).text            # the app never learns the Telegram id
    assert c.put("/_yanos/app/kv?k=settings", headers=ha, content=json.dumps({"theme": "dark"})).status_code == 200
    assert c.get("/_yanos/app/kv?k=settings", headers=ha).json() == {"value": {"theme": "dark"}}
    assert c.get("/_yanos/app/kv?k=settings", headers=hb).json() == {"value": None}
    # without the header, from another address or without the seat: refused
    assert c.get("/_yanos/app/kv?k=settings", headers={k: v for k, v in ha.items() if k != "x-yanos-app"}).status_code == 403
    assert c.get("/_yanos/app/kv?k=settings", headers={**ha, "origin": "https://play-evil.example.test"}).status_code == 403
    assert c.get("/_yanos/app/kv?k=settings", headers={**ha, "origin": f"https://{HOST}"}).status_code == 200
    assert c.get("/_yanos/app/kv?k=settings", headers={"host": HOST, "x-yanos-app": "1"}).status_code == 403
    assert c.get("/_yanos/app/kv?k=settings", headers={**ha, "host": "play-other.example.test"}).status_code == 403
    for k in ("contact:1", "contact:2", "other"):
        c.put(f"/_yanos/app/kv?k={k}", headers=ha, content=b"1")
    assert c.get("/_yanos/app/kv/list?prefix=contact:", headers=ha).json() == {"keys": ["contact:1", "contact:2"]}
    assert c.get("/_yanos/app/kv/list?prefix=c&values=1", headers=ha).json()["items"][0] == {"key": "contact:1", "value": 1}
    assert c.get("/_yanos/app/kv/list?prefix=%25", headers=ha).json() == {"keys": []}   # % is a character, not a wildcard
    assert c.post("/_yanos/app/kv/incr", headers=ha, json={"key": "n", "by": 2}).json() == {"value": 2}
    assert c.post("/_yanos/app/kv/incr", headers=ha, json={"key": "n", "by": -5}).json() == {"value": -3}
    assert c.put("/_yanos/app/kv?k=big", headers=ha, content=b'"' + b"x" * (1024 * 1024 + 10) + b'"').status_code == 413
    c.delete("/_yanos/app/kv?k=other", headers=ha)
    assert c.get("/_yanos/app/kv?k=other", headers=ha).json() == {"value": None}
    c.post("/_yanos/app/kv/flush", headers=ha)
    assert c.get("/_yanos/app/kv/list", headers=ha).json() == {"keys": []}
    assert c.get("/_yanos/app/kv?k=settings", headers=hb).json() == {"value": None}
    app.db.set_access("x.tasks", [])                                         # access taken away: the data is out of reach
    assert c.get("/_yanos/app/me", headers=ha).status_code == 403


def test_files(yan, tmp_path):
    app, c = yan
    _install(app)
    ha, _ = _seat(app, c, A)
    hb, _ = _seat(app, c, B)
    r = c.put("/_yanos/app/fs/file?p=/Documents/plan.txt&parents=1", headers=ha, content=b"hello")
    assert r.status_code == 200 and r.json()["path"] == "/Documents/plan.txt" and r.json()["size"] == 5
    assert c.get("/_yanos/app/fs/file?p=/Documents/plan.txt", headers=ha).content == b"hello"
    assert c.get("/_yanos/app/fs/file?p=/Documents/plan.txt", headers=hb).status_code == 404   # someone else's file
    assert c.put("/_yanos/app/fs/file?p=/Documents/plan.txt&overwrite=0", headers=ha, content=b"x").status_code == 409
    assert c.put("/_yanos/app/fs/file?p=/Documents/plan.txt&dedupe=1", headers=ha, content=b"x").json()["name"] == "plan (1).txt"
    assert c.put("/_yanos/app/fs/file?p=/Nope/a.txt", headers=ha, content=b"x").status_code == 404   # no such folder, no parents
    names = [i["name"] for i in c.get("/_yanos/app/fs/list?p=/Documents", headers=ha).json()["items"]]
    assert names == ["plan (1).txt", "plan.txt"]
    assert c.get("/_yanos/app/fs/list?p=/", headers=ha).json()["items"][0]["is_dir"]
    # out of the person's folder: never
    for bad in ("/../../yanos.db", "/Documents/../../x", "C:/x", "/a/\x00b"):
        assert c.get("/_yanos/app/fs/file", params={"p": bad}, headers=ha).status_code in (400, 404)
        assert c.put("/_yanos/app/fs/file", params={"p": bad, "parents": "1"}, headers=ha, content=b"x").status_code in (400, 404)
    # HTML never runs as a page of the app: it comes as a download
    c.put("/_yanos/app/fs/file?p=/x.html", headers=ha, content=b"<script>1</script>")
    assert "attachment" in c.get("/_yanos/app/fs/file?p=/x.html", headers=ha).headers["content-disposition"]
    assert c.post("/_yanos/app/fs/mkdir", headers=ha, json={"p": "/Pics/2026", "parents": True}).json()["is_dir"]
    assert c.post("/_yanos/app/fs/move", headers=ha, json={"from": "/Documents/plan.txt", "to": "/Pics/2026/plan.txt"}).json()["path"] == "/Pics/2026/plan.txt"
    assert c.post("/_yanos/app/fs/move", headers=ha, json={"from": "/Pics/2026/plan.txt", "to": "/Pics/copy.txt", "copy": True}).status_code == 200
    assert c.post("/_yanos/app/fs/move", headers=ha, json={"from": "/Pics", "to": "/Pics/2026/x"}).status_code == 400   # into itself
    assert c.get("/_yanos/app/fs/stat?p=/Pics/copy.txt", headers=ha).json()["size"] == 5
    assert c.delete("/_yanos/app/fs?p=/Pics", headers=ha).status_code == 409                       # not empty
    assert c.delete("/_yanos/app/fs?p=/Pics&recursive=1", headers=ha).status_code == 200
    assert c.get("/_yanos/app/fs/stat?p=/Pics", headers=ha).status_code == 404
    assert c.delete("/_yanos/app/fs?p=/", headers=ha).status_code == 400                           # the home folder stays
    used = c.get("/_yanos/app/fs/space", headers=ha).json()
    assert used["used"] > 0 and used["capacity"] == 512 * 1024 * 1024


def test_files_quota(yan, monkeypatch):
    app, c = yan
    from yanos_core import staticapps
    _install(app)
    ha, _ = _seat(app, c, A)
    monkeypatch.setattr(staticapps, "FILES_QUOTA", 100)
    assert c.put("/_yanos/app/fs/file?p=/a.bin", headers=ha, content=b"x" * 60).status_code == 200
    assert c.put("/_yanos/app/fs/file?p=/b.bin", headers=ha, content=b"x" * 60).status_code == 507
    assert c.put("/_yanos/app/fs/file?p=/a.bin", headers=ha, content=b"x" * 90).status_code == 200   # replacing counts the old size out
    assert c.get("/_yanos/app/fs/list?p=/", headers=ha).json()["items"][0]["name"] == "a.bin"          # no temp files left over


def test_intro_sound_setting_and_bridge_in_launcher():
    from pathlib import Path
    js = (Path(__file__).parents[1] / "yanos_core" / "web" / "launcher" / "core.js").read_text(encoding="utf-8")
    assert 'introSound: "on"' in js and 'K.segmented("introSound"' in js
    assert '"drive.save"' in js and '"drive.list"' in js and '"drive.read"' in js
    strings = json.loads((Path(__file__).parents[1] / "yanos_core" / "strings.json").read_text(encoding="utf-8"))
    assert "function showTab(" in js and "function minimizeFrame(" in js and 'id = "af-dock"' in js   # apps in tabs
    for k in ("intro.title", "intro.sound", "edition.based", "edition.source_zip", "tabs.close_app", "tabs.open_n", "tabs.to_yanos"):
        assert all(strings[k][lang] for lang in ("en", "pl", "ru", "uk"))


def test_owner_reupload_updates_and_eval_flag(yan):
    app, c = yan
    from yanos_core.staticapps import StaticApps
    st = StaticApps(app.cfg, app.db)
    first = _install(app)
    # the owner uploads the same app again (a folder of ZIPs): a new version of it, not "tasks-2"
    again = st.install(_zip({"index.html": "<h1>v2</h1>", "yanos.json": json.dumps({"id": "tasks", "eval": True})}), same_id_updates=True)
    assert again["id"] == first["id"] and len(again["versions"]) == 2 and again["eval"] is True
    # anyone else's upload (a developer's) with the same id never touches it
    other = st.install(_zip({"index.html": "<h1>x</h1>", "yanos.json": json.dumps({"id": "tasks"})}))
    assert other["id"] != first["id"] and other["slug"] == "tasks-2"
    hdr, _ = _seat(app, c, A)
    csp = c.get("/", headers=hdr).headers["content-security-policy"]
    assert "'unsafe-eval'" in csp and "worker-src 'self' blob:" in csp and "connect-src 'self' data: blob:" in csp
    st.install(_zip({"index.html": "<h1>v3</h1>", "yanos.json": json.dumps({"id": "tasks"})}), same_id_updates=True)
    assert "'unsafe-eval'" not in c.get("/", headers=hdr).headers["content-security-policy"]   # only while the app asks for it


def test_remove_with_data_wipes_app_files(yan):
    app, c = yan
    _install(app)
    ha, _ = _seat(app, c, A)
    hb, _ = _seat(app, c, B)
    c.put("/_yanos/app/fs/file?p=/a.txt", headers=ha, content=b"hello")
    c.put("/_yanos/app/fs/file?p=/b.txt", headers=hb, content=b"hi")
    c.put("/_yanos/app/kv?k=x", headers=ha, content=b"1")
    la = login(app, A)
    c.post("/api/apps/x.tasks/install", headers=la, json={})
    u = c.get("/api/apps/x.tasks/usage", headers=la).json()
    assert u["files"] == 1 and u["bytes"] == 5 and u["docs"] == 1
    assert c.post("/api/apps/x.tasks/uninstall", headers=la, json={"purge": True}).status_code == 200
    assert c.get("/api/apps/x.tasks/usage", headers=la).json() == {"docs": 0, "files": 0, "bytes": 0, "keys": 0}
    assert c.get("/_yanos/app/fs/file?p=/b.txt", headers=hb).content == b"hi"          # someone else's files stay
    assert c.post("/_yanos/app/kv/incr", headers=ha, json={"key": "n", "by": "x"}).status_code == 400
    assert c.post("/_yanos/app/kv/incr", headers=ha, content=b"[1]").status_code == 400
