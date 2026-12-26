"""Every game earns achievements from the time spent in it, also a game made by another developer."""
import datetime as dt

from test_v8 import A, login, yan  # noqa: F401  (fixture)
from yanos_core import games


def test_any_game_earns_achievements_from_play_time(yan):
    app, c = yan
    app.db.put_custom_app("x.chess", {"title": {"en": "Chess"}, "icon": "♟", "url": "https://chess.example.test", "category": "games", "open_in": "frame"})
    app.db.set_access("x.chess", [("all", 0)])
    h = login(app, A)
    c.put("/api/games/me", headers=h, json={"nick": "Kasp"})                # the rating lists players with a nickname
    ach = c.get("/api/games/achievements", headers=h).json()
    mine = {a["id"]: a for a in ach["list"] if a["game"] == "x.chess"}
    assert set(mine) == {"g:x.chess:first", "g:x.chess:hour", "g:x.chess:days5"} and not any(a["got"] for a in mine.values())
    today = dt.date.today()
    for i in range(5):                                   # five days, 20 minutes each: the first game, an hour (100 min) and five days
        app.db._q("INSERT INTO app_time VALUES (?,?,?,?,?)", ((today - dt.timedelta(days=i)).isoformat(), A, "x.chess", 1200, 1))
    ach = c.get("/api/games/achievements", headers=h).json()
    got = {a["id"] for a in ach["list"] if a["got"]}
    assert {"g:x.chess:first", "g:x.chess:hour", "g:x.chess:days5"} <= got
    assert ach["points"] == 5 + 15 + 20
    assert c.get("/api/games/rating", headers=h).json()["top"][0]["score"] == 40
    assert c.get("/api/games/center", headers=h).json()["time"]["x.chess"]["days"] == 5


def test_points_of_generic_and_own_achievements():
    assert games.ach_points("g:any:hour") == 15 and games.ach_points("spider_4") == 50 and games.ach_points("nope") == 0


def test_asking_to_become_a_developer(yan):
    app, c = yan
    h = login(app, A + 77)
    assert c.post("/api/dev/request", headers=h, json={"about": "a puzzle game"}).json() == {"ok": True}
    assert c.post("/api/dev/request", headers=h, json={}).json()["waiting"]                  # once a day
    import asyncio
    asyncio.run(app.launcher.devs.grant_from_bot(A + 77, True, 1))                          # "yes" in the owner's bot chat
    assert app.launcher.devs.is_dev(A + 77)


def test_upload_mode_goes_into_subfolders_and_makes_new_ones(yan):
    import asyncio
    import json
    app, c = yan
    app.db.touch_user({"id": A, "first_name": "A"}, status="approved")
    app.db.set_access("storage", [("user", A)])
    app.db.put_doc("drive", A, "folders", "f1", json.dumps({"path": "Work/2026/Reports"}))
    edits = []

    async def api(method, **p):
        if method == "editMessageText":
            edits.append(p)
        return {"message_id": 800}
    app.bot.api = api
    um = app.bot.upload_mode
    asyncio.run(um.start(app.db.get_user(A)))
    top = json.loads(app.db.kv_get(f"umopts:{A}"))
    i = next(n for n, o in enumerate(top["opts"]) if o[0] == "Work")
    assert top["opts"][i][3] == "open"                                        # it has subfolders: it opens
    asyncio.run(um.choose(A, f"um:{i}", {"message_id": 800}))
    inside = json.loads(app.db.kv_get(f"umopts:{A}"))
    assert inside["path"] == "Work" and [o[0] for o in inside["opts"]] == ["Work", "Work/2026"]
    asyncio.run(um.choose(A, "um:new", {"message_id": 800}))                 # a new folder inside "Work"
    assert um.naming(A)
    asyncio.run(um.new_folder(app.db.get_user(A), {"message_id": 9, "text": "Invoices"}))
    assert not um.naming(A) and um.sessions[A]["folder"] == "Work/Invoices"
    assert "Work/Invoices" in um._paths(A)
