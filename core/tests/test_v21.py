"""Shared albums: invite with consent, photos stay on their owner's Drive and open only for members."""
from test_v8 import A, B, login, yan  # noqa: F401  (fixture)

C = 1003


def test_shared_album(yan):
    app, c = yan
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])
    app.db.set_access("gallery", [("all", 0)])

    async def quiet(*a, **kw):
        return 1
    app.bot.send_get = quiet
    app.bot.notify_user = quiet
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]})
    for u, fid in ((A, "pa"), (B, "pb")):
        app.db.add_file({"id": fid, "owner": u, "kind": "drive", "name": f"{fid}.jpg", "size": 3, "mime": "image/jpeg", "folder": "Photos", "tg_file_id": "x"})
        p = app.launcher.cache._path(fid)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"jpg")
    aid = c.post("/api/albums", headers=ha, json={"name": "Trip"}).json()["id"]
    assert c.post(f"/api/albums/{aid}/members", headers=ha, json={"people": [B, C]}).json()["sent"] == 1    # C shares no chat
    assert c.get(f"/api/albums/{aid}", headers=hb).status_code == 404                       # invited, not in yet
    assert c.get("/api/albums", headers=hb).json()["invites"][0]["id"] == aid
    c.post(f"/api/albums/{aid}/answer", headers=hb, json={"yes": True})
    assert c.post(f"/api/albums/{aid}/items", headers=ha, json={"ids": ["pa", "pb"]}).json()["added"] == 1   # only my own files
    c.post(f"/api/albums/{aid}/items", headers=hb, json={"ids": ["pb"]})
    assert {i["id"] for i in c.get(f"/api/albums/{aid}", headers=ha).json()["items"]} == {"pa", "pb"}
    assert c.get("/api/files/pb/content", headers=ha).status_code == 200                   # B's photo opens for A
    assert c.get("/api/files/pb/content", headers=hc).status_code == 404                   # not for anyone else
    assert c.delete(f"/api/albums/{aid}/items/pa", headers=hb).status_code == 404           # B can not take out A's photo
    c.delete(f"/api/albums/{aid}/members/{B}", headers=hb)                                  # B leaves: their photos go too
    assert [i["id"] for i in c.get(f"/api/albums/{aid}", headers=ha).json()["items"]] == ["pa"]
    assert c.get("/api/files/pb/content", headers=ha).status_code == 404
    assert c.delete(f"/api/albums/{aid}", headers=hb).status_code == 404
    assert c.delete(f"/api/albums/{aid}", headers=ha).json()["ok"]
