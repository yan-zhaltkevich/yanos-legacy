"""Gallery (albums as folders, AI captions from one contact sheet) and the store's tabs."""
import json

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import apps


def test_gallery_describe_is_checked_and_cheap(yan):
    app, c = yan
    app.db.set_access("gallery", [("all", 0)])
    h = login(app, A)
    seen = []

    async def fake_ai(uid, name, system, messages, json_mode=False, max_tokens=1500):
        seen.append((uid, system, messages, max_tokens))
        return json.dumps({"title": "Sea", "subtitle": "July", "cover": 3, "captions": {"21": "Waves", "22": "Sand", "99": "nope", "x": "bad"}})
    app.launcher._call_ai = fake_ai
    r = c.post("/api/gallery/describe", headers=h, json={"image": "QUJD", "n": 5, "start": 20, "album": 'Trip "x"', "mode": "captions"})
    assert r.status_code == 200
    assert r.json()["captions"] == {"21": "Waves", "22": "Sand"} and r.json()["cover"] == 0      # numbers outside 21..25 are dropped
    uid, system, messages, max_tokens = seen[-1]
    assert uid == A and len(messages) == 1 and messages[0]["image"] == "QUJD" and max_tokens <= 300 + 40 * 20   # one picture, one request
    assert "captions" in system and "Never invent names" in system
    assert c.post("/api/gallery/describe", headers=h, json={"n": 3}).status_code == 400
    assert c.post("/api/gallery/describe", headers=h, json={"image": "A" * 3_000_001, "n": 3}).status_code == 413
    app.db.set_access("gallery", [])
    assert c.post("/api/gallery/describe", headers=login(app, B), json={"image": "QUJD", "n": 1}).status_code == 404


def test_store_tabs(yan):
    app, c = yan
    app.db.put_custom_app("x.shop-1", {"title": {"en": "Stock"}, "icon": "📦", "url": "https://stock.example.test", "category": "business", "open_in": "frame"})
    app.db.put_custom_app("x.game-1", {"title": {"en": "Chess"}, "icon": "♟", "url": "https://chess.example.test", "category": "apps", "open_in": "frame"})
    app.db.set_store_meta("x.game-1", {"tab": "games", "featured": True})
    items = {a["id"]: a for a in apps.store(app.db, app.registry, A, True)}
    assert items["x.shop-1"]["tab"] == "business" and items["x.game-1"]["tab"] == "games" and items["todo"]["tab"] == "apps"
    assert items["gallery"]["category"] == "files"
    # the gallery's albums are folders: renaming one works for Gallery users without the Drive app
    app.db.set_access("gallery", [("all", 0)])
    h = login(app, B)
    assert c.post("/api/folders/rename", headers=h, json={"old": "Photos/Trip", "new": "Photos/Sea"}).status_code == 200
    assert c.get("/api/files?kind=drive", headers=h).status_code == 200
