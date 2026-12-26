"""Time in apps, ideas / reports, the install page and manifest, big files locked when Storage+ ends."""
import json

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)


def test_time_in_apps_is_private_and_reaches_admin_analytics(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    ha, hb = login(app, A), login(app, B)
    assert c.post("/api/usage", headers=ha, json={"app": "todo", "seconds": 0, "open": True}).status_code == 200
    c.post("/api/usage", headers=ha, json={"app": "todo", "seconds": 120})
    c.post("/api/usage", headers=hb, json={"app": "todo", "seconds": 30, "open": True})
    assert c.post("/api/usage", headers=ha, json={"app": "notes", "seconds": 5}).status_code == 400     # no access to notes
    assert c.post("/api/usage", headers=ha, json={"app": "todo", "seconds": 99999}).status_code == 400
    mine = c.get("/api/usage/me", headers=ha).json()["rows"]
    assert len(mine) == 1 and mine[0]["seconds"] == 120 and mine[0]["opens"] == 1                   # only A's own rows
    from yanos_core.insights import analytics
    d = analytics(app.db, app.registry, 7, "en")
    todo = next(a for a in d["apps"] if a["app"] == "todo")
    assert todo["users"] == 2 and todo["seconds"] == 150 and todo["top"][0]["tg_id"] == A and d["people"] == 2


def test_feedback_is_stored_and_owner_reply_goes_back(yan):
    app, c = yan
    h = login(app, A)
    sent = []

    async def send_get(chat_id, text, **kw):
        sent.append((chat_id, text))
        return 900
    app.bot.send_get = send_get
    r = c.post("/api/feedback", headers=h, json={"kind": "bug", "text": "The calendar is slow", "app": "calendar"})
    assert r.status_code == 200
    row = app.db._one("SELECT * FROM feedback")
    assert (row["tg_id"], row["kind"], row["app"], row["status"]) == (A, "bug", "calendar", "new")
    assert sent and sent[0][0] == app.cfg.owner_id and "calendar is slow" in sent[0][1]
    assert app.db.kv_get("support_msg:900") == str(A)               # the owner's Reply in the bot reaches the author
    assert c.post("/api/feedback", headers=h, json={"text": ""}).status_code == 400


def test_install_page_and_manifest_are_public(yan):
    app, c = yan
    r = c.get("/install?lang=ru")
    assert r.status_code == 200 and "Установка YanOS" in r.text and "Safari" in r.text and "@yan_os_bot" in r.text
    m = c.get("/manifest.webmanifest").json()
    assert m["display"] == "standalone" and m["start_url"] == "/"
    assert "apple-mobile-web-app-capable" in c.get("/").text                                      # also on the sign-in page


def test_big_files_lock_when_storage_plus_ends(yan):
    app, c = yan
    app.db.set_access("drive", [("all", 0)])
    h = login(app, A)
    app.db.add_file({"id": "big1", "owner": A, "kind": "drive", "name": "film.mp4", "size": 50_000_000, "tg_file_id": "P1",
                     "meta": json.dumps({"parts": ["P1", "P2", "P3"]})})
    r = c.get("/api/files/big1/content", headers=h)
    assert r.status_code == 402 and r.json()["error"] == "need_plus"
    assert app.db.file("big1")                                                    # kept, not deleted
