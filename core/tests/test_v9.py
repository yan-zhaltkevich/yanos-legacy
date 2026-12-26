"""Starter apps for newly approved people, books on Drive (read-only listing), food fields from the AI estimate."""
import asyncio
import json

from test_v8 import A, login, yan  # noqa: F401  (fixture)


def test_starter_apps_on_approval(yan):
    app, c = yan
    app.db.touch_user({"id": A, "first_name": "New"}, status="pending")
    app.db.kv_set("default_apps", json.dumps(["todo", "books"]))
    asyncio.run(app.bot.approve(None, A, None))
    assert app.db.can_use("todo", A) and app.db.can_use("books", A) and not app.db.can_use("notes", A)
    assert set(app.db.installed(A)) >= {"todo", "books"}


def test_books_listed_on_drive_but_not_uploaded_there(yan):
    app, c = yan
    app.db.set_access("books", [("all", 0)])
    h = login(app, A)
    app.db.add_file({"id": "o1", "owner": A, "kind": "books", "name": "war.fb2", "size": 10, "tg_file_id": "x"})
    app.db.add_file({"id": "b1", "owner": A, "kind": "books", "name": "war.yanbook", "size": 10, "folder": ".read", "tg_file_id": "y"})
    items = c.get("/api/files?kind=books", headers=h).json()["items"]
    assert {i["id"] for i in items} == {"o1", "b1"}           # the app hides the converted copies (folder ".read")
    assert c.post("/api/files?kind=books&name=x.txt", headers=h, content=b"x").status_code == 404


def test_food_estimate_keeps_fiber_and_sugar(yan):
    app, c = yan
    app.db.set_access("calories", [("all", 0)])

    async def fake_ai(uid, name, system, messages, json_mode=False, max_tokens=1500):
        assert "fiber" in system
        return json.dumps({"items": [{"name": "Oatmeal", "grams": 200, "kcal": 150, "protein": 5, "fat": 3, "carbs": 27, "fiber": 4, "sugar": 1}], "note": "n"})
    app.launcher._call_ai = fake_ai
    r = c.post("/api/calories/estimate", headers=login(app, A), json={"text": "oatmeal"})
    assert r.json()["items"][0]["fiber"] == 4 and r.json()["items"][0]["sugar"] == 1
