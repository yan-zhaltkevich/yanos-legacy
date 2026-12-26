"""My company: only with the subscription, members get the company space, removal leaves a normal account."""
import json
import time

from test_v8 import A, B, login, yan  # noqa: F401  (fixture)

C = 1003


def _setup(app):
    for u in (A, B, C):
        app.db.touch_user({"id": u, "first_name": f"U{u}"}, status="approved")
        app.db.ensure_yanos_id(u)

    async def notify_user(uid, text, **kw):
        return None
    app.bot.notify_user = notify_user


def test_company_lifecycle(yan):
    app, c = yan
    _setup(app)
    ha, hb, hc = login(app, A), login(app, B), login(app, C)
    assert c.post("/api/orgs", headers=ha, json={"name": "Coffee"}).status_code == 402           # no subscription
    app.db.grant(A, "business", "sub", int(time.time()) + 86400)
    oid = c.post("/api/orgs", headers=ha, json={"name": "Coffee"}).json()["id"]
    assert c.post("/api/orgs", headers=ha, json={"name": "Second"}).status_code == 409             # one company per owner
    assert c.get(f"/api/orgs/{oid}", headers=hb).status_code == 404                                # nobody outside sees it
    assert not app.db.org_grants(B, "chat")
    c.post(f"/api/orgs/{oid}/members", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]})
    c.post(f"/api/orgs/requests/{oid}", headers=hb, json={"accept": True})                 # B says yes
    assert app.db.org_grants(B, "chat") and app.db.org_grants(B, "calendar") and not app.db.org_grants(B, "finance")
    chats = c.get("/api/chat", headers=hb).json()["chats"]
    assert len(chats) == 1 and chats[0]["org"] == oid                                              # the general company chat
    # a company DM is a different chat from a personal one
    dm = c.post("/api/chat/dm", headers=hb, json={"tg_id": A, "org": oid}).json()["id"]
    assert c.post("/api/chat/dm", headers=hc, json={"tg_id": A, "org": oid}).status_code == 404     # C is not in the company
    # company calendar: members add, only the author / admins change
    eid = c.post(f"/api/orgs/{oid}/events", headers=hb, json={"title": "Inventory", "date": "2026-10-20"}).json()["id"]
    aid = c.post(f"/api/orgs/{oid}/events", headers=ha, json={"title": "Meeting", "date": "2026-10-21"}).json()["id"]
    assert c.put(f"/api/orgs/{oid}/events/{aid}", headers=hb, json={"title": "x", "date": "2026-10-21"}).status_code == 403
    assert c.put(f"/api/orgs/{oid}/events/{eid}", headers=ha, json={"title": "Stock count", "date": "2026-10-20"}).status_code == 200
    assert c.get(f"/api/orgs/{oid}/events", headers=hc).status_code == 404
    # invitation link
    code = c.post(f"/api/orgs/{oid}/invite", headers=ha, json={}).json()["code"]
    assert c.post("/api/orgs/join", headers=hc, json={"code": code}).json()["id"] == oid
    assert c.delete(f"/api/orgs/{oid}/members/{C}", headers=hb).status_code == 403                 # members can not remove others
    # removed: the company part is gone, the account stays
    c.delete(f"/api/orgs/{oid}/members/{B}", headers=ha)
    assert c.get("/api/chat", headers=hb).status_code == 404 and not app.db.org_grants(B, "chat")   # Messages came only with the company
    assert not app.db._q("SELECT 1 FROM chats WHERE id=?", (dm,))
    assert app.db.get_user(B)["status"] == "approved"
    # the subscription ends: the company pauses for everyone
    app.db._q("DELETE FROM entitlements WHERE tg_id=?", (A,))
    assert not app.db.org_grants(C, "chat")
    assert c.get("/api/orgs", headers=hc).json()["orgs"][0]["live"] is False


def test_time_sheet_reads_company_job_only(yan):
    app, c = yan
    _setup(app)
    ha, hb = login(app, A), login(app, B)
    for m in ("business", "biz_time"):
        app.db.grant(A, m, "sub", int(time.time()) + 86400)
    oid = c.post("/api/orgs", headers=ha, json={"name": "Shop"}).json()["id"]
    c.post(f"/api/orgs/{oid}/members", headers=ha, json={"yanos_id": app.db.get_user(B)["yanos_id"]})
    c.post(f"/api/orgs/requests/{oid}", headers=hb, json={"accept": True})                 # B says yes
    assert json.loads(app.db.doc("work", B, "jobs", f"org-{oid}")["data"])["org"] == oid           # the company job appeared in Work
    app.db.put_doc("work", B, "shifts", "s1", json.dumps({"job": f"org-{oid}", "date": "2026-09-03", "start": "08:00", "end": "16:30", "break": 30, "kind": "work"}))
    app.db.put_doc("work", B, "shifts", "s2", json.dumps({"job": "my-own", "date": "2026-09-03", "start": "18:00", "end": "22:00", "kind": "work"}))
    app.db.put_doc("work", B, "shifts", "s3", json.dumps({"job": f"org-{oid}", "date": "2026-09-04", "kind": "sick"}))
    r = c.get(f"/api/orgs/{oid}/time?month=2026-09", headers=ha).json()
    b = next(p for p in r["people"] if p["tg_id"] == B)
    assert b["hours"] == 8.0 and b["sick"] == 1 and b["days"] == 1                                  # the personal job is never shown
    assert c.get(f"/api/orgs/{oid}/time?month=2026-09", headers=hb).status_code == 404              # only admins
    c.delete(f"/api/orgs/{oid}/members/{B}", headers=ha)
    job = json.loads(app.db.doc("work", B, "jobs", f"org-{oid}")["data"])
    assert job["org"] is None and job["active"] is False                                            # kept as their own record
