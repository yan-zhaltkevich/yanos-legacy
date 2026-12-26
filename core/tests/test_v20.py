"""Security fixes from the audit: zip bombs, company chat roles, invitation links, request size, Drive files as pages."""
import io
import json
import time
import zipfile

import pytest

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)
from yanos_core import books

C = 1003


def test_zip_bomb_and_picture_cap():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("p1.jpg", b"\x00" * (5 * 1024 * 1024))           # 5 MB of zeros packs into a few KB
    with pytest.raises(books.BookError, match="bad_zip"):
        books.parse("bomb.cbz", buf.getvalue())
    b = books.Book()
    b.image_bytes = books.IMAGES_TOTAL - 10
    with pytest.raises(books.BookError):
        b.add_image(b"\xff\xd8" + b"1" * 100, "image/jpeg")


def test_company_chat_roles_and_links(yan):
    app, c = yan
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)

    async def notify_user(uid, text, **kw):
        return None
    app.bot.notify_user = notify_user
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    app.db.grant(A, "business", "sub", int(time.time()) + 86400)
    oid = c.post("/api/orgs", headers=ha, json={"name": "Co"}).json()["id"]
    c.post(f"/api/orgs/{oid}/members", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"], "role": "admin"})
    c.post(f"/api/orgs/requests/{oid}", headers=hb, json={"accept": True})                 # B says yes
    cid = c.post(f"/api/orgs/{oid}/chats", headers=hb, json={"name": "Ops"}).json()["id"]        # B (admin) creates a chat
    c.put(f"/api/orgs/{oid}/members/{B}", headers=ha, json={"role": "member"})                   # then becomes a member
    assert c.delete(f"/api/chat/{cid}/members/{A}", headers=hb).status_code == 404               # can not put anyone out any more
    code = c.post(f"/api/orgs/{oid}/invite", headers=ha, json={}).json()["code"]
    assert c.delete(f"/api/orgs/{oid}/invites/{code}", headers=ha).json()["ok"]
    assert c.post("/api/orgs/join", headers=hc, json={"code": code}).status_code == 404           # revoked
    code2 = c.post(f"/api/orgs/{oid}/invite", headers=ha, json={}).json()["code"]
    c.delete(f"/api/orgs/{oid}/members/{B}", headers=ha)                                         # removing someone ends every link
    assert c.post("/api/orgs/join", headers=hb, json={"code": code2}).status_code == 404
    # an event colour can not carry styles into other people's pages
    eid = c.post(f"/api/orgs/{oid}/events", headers=ha, json={"title": "x", "date": "2026-10-20", "color": "red;background:url(https://e/t)"}).json()["id"]
    ev = next(e for e in c.get(f"/api/orgs/{oid}/events", headers=ha).json()["events"] if e["id"] == eid)
    assert ev["color"] == ""


def test_request_size_and_file_pages(yan, tmp_path):
    app, c = yan
    h = login(app, A)
    r = c.put("/api/docs/todo/tasks/x", headers={**h, "content-type": "application/json"}, content=b"{" + b" " * (3 * 1024 * 1024) + b"}")
    assert r.status_code == 413
    # a Drive file of type text/html is never shown as a page of YanOS
    app.db.add_file({"id": "evil1", "owner": A, "kind": "drive", "name": "invoice.pdf", "size": 30, "mime": "text/html", "tg_file_id": "x", "meta": "{}"})
    p = app.launcher.cache._path("evil1")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"<h1>pay here</h1>")
    r = c.get("/api/files/evil1/content", headers=h)
    assert r.headers["content-disposition"].startswith("attachment") and "sandbox" in r.headers["content-security-policy"]
    # another user's site post can not be overwritten by its id
    app.db.put_post("site-a", "p1", "hello", json.dumps({"title": "A"}), "published")
    app.db.put_post("site-b", "p1", "pwned", json.dumps({"title": "B"}), "published")
    assert app.db._q("SELECT site, slug FROM posts WHERE id='p1'")[0][:] == ("site-a", "hello")


def test_double_send_and_pins(yan):
    app, c = yan
    for u in (A, B):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])

    async def send_get(chat_id, text, **kw):
        return 1
    app.bot.send_get = send_get
    ha, hb = login(app, A), login(app, B)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    ids = {c.post(f"/api/chat/{cid}/messages", headers=ha, json={"text": "hi"}).json()["id"] for _ in range(4)}
    assert len(ids) == 1                                                     # a quick double tap is one message
    mid = ids.pop()
    assert c.post(f"/api/chat/{cid}/messages/{mid}/pin", headers=hb, json={}).json()["pins"][0]["id"] == mid
    assert c.get(f"/api/chat/{cid}/messages", headers=ha).json()["pins"][0]["text"] == "hi"
    assert c.post(f"/api/chat/{cid}/messages/{mid}/pin", headers=login(app, 1009), json={}).status_code in (404, 403)


def test_person_card_follows_visibility(yan):
    app, c = yan
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)
    app.db.set_access("chat", [("all", 0)])

    async def send_get(chat_id, text, **kw):
        return 1
    app.bot.send_get = send_get
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    cid = c.post("/api/chat/dm", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]}).json()["id"]
    app.db.put_doc("prefs", B, "profile", "card", json.dumps({"city": "Kraków", "birthday": "2000-05-01", "show": {"city": "all"}}))
    assert c.get(f"/api/people/{B}", headers=ha).json()["fields"] == {}          # B has not answered yet: nothing personal
    c.post(f"/api/chat/{cid}/messages", headers=hb, json={"text": "hi"})
    assert c.get(f"/api/people/{B}", headers=ha).json()["fields"] == {"city": "Kraków"}   # the birthday is "only me"
    assert c.get(f"/api/people/{B}", headers=hc).status_code == 404               # no chat together
