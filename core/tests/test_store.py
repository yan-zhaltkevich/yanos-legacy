import asyncio
import json
import time

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token

OWNER, BUYER = 100000001, 3001
ADMIN, APP = "yanos-abc12345.example.test", "os.example.test"


@pytest.fixture
def yan(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host=ADMIN, owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=b"k" * 32)
    app = YanOS(cfg)
    calls = []

    async def fake_api(method, **params):
        calls.append((method, params))
        return "https://t.me/$invoice" if method == "createInvoiceLink" else {"message_id": 1}
    app.bot.api = fake_api
    with TestClient(app, base_url=f"https://{APP}") as c:
        yield app, c, calls


def session(app, tg_id, host):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, host, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{host}"}


def item(c, h, app_id):
    return next(x for x in c.get("/api/store", headers=h).json()["apps"] if x["id"] == app_id)


def pay(app, uid, payload, amount, charge, **extra):
    asyncio.run(app.bot.handle({"update_id": 1, "message": {"message_id": 5, "from": {"id": uid, "first_name": "B"},
        "chat": {"id": uid, "type": "private"}, "successful_payment": {"currency": "XTR", "total_amount": amount,
        "invoice_payload": payload, "telegram_payment_charge_id": charge, **extra}}}))


def test_buy_with_stars(yan):
    app, c, calls = yan
    adm = session(app, OWNER, ADMIN)
    assert c.put(f"https://{ADMIN}/api/prices/calories", headers=adm, json={"buy": 50, "sub": 0}).json()["ok"]
    h = session(app, BUYER, APP)
    it = item(c, h, "calories")
    assert it["state"] == "buy" and it["price"]["buy"] == 50
    assert c.get("/api/docs/calories/log", headers=h).status_code == 404       # not usable yet
    assert item(c, h, "todo")["state"] == "locked"                             # no access rule, not for sale

    assert c.post("/api/store/calories/invoice", headers=h, json={"kind": "buy"}).json()["link"].startswith("https://t.me/")
    inv = [p for m, p in calls if m == "createInvoiceLink"][-1]
    assert inv["currency"] == "XTR" and inv["prices"][0]["amount"] == 50 and inv.get("subscription_period") is None

    # pre-checkout: accepted while the price is the same, refused after a change
    asyncio.run(app.bot.handle({"update_id": 2, "pre_checkout_query": {"id": "q1", "from": {"id": BUYER},
        "currency": "XTR", "total_amount": 50, "invoice_payload": inv["payload"]}}))
    assert [p for m, p in calls if m == "answerPreCheckoutQuery"][-1]["ok"] is True
    asyncio.run(app.bot.handle({"update_id": 3, "pre_checkout_query": {"id": "q2", "from": {"id": BUYER + 1},
        "currency": "XTR", "total_amount": 50, "invoice_payload": inv["payload"]}}))
    assert [p for m, p in calls if m == "answerPreCheckoutQuery"][-1]["ok"] is False   # someone else's invoice

    pay(app, BUYER, inv["payload"], 50, "ch1")
    pay(app, BUYER, inv["payload"], 50, "ch1")                                 # delivered twice: one payment
    assert len(app.db.payments()) == 1
    it = item(c, h, "calories")
    assert it["state"] == "open" and it["installed"] and it["owned"]["kind"] == "buy" and it["owned"]["until"] is None
    assert c.get("/api/docs/calories/log", headers=h).status_code == 200
    assert c.post("/api/store/calories/invoice", headers=h, json={"kind": "buy"}).status_code == 400   # already owned


def test_subscription_and_renewal_cancel(yan):
    app, c, calls = yan
    app.db.set_app_price("ai", 0, 30, True, True)
    h = session(app, BUYER, APP)
    assert item(c, h, "ai")["price"] == {"buy": 0, "sub": 30, "sub_only": True}
    assert c.post("/api/store/ai/invoice", headers=h, json={"kind": "buy"}).status_code == 400
    c.post("/api/store/ai/invoice", headers=h, json={"kind": "sub"})
    inv = [p for m, p in calls if m == "createInvoiceLink"][-1]
    assert inv["subscription_period"] == 30 * 86400
    exp = int(time.time()) + 30 * 86400
    pay(app, BUYER, inv["payload"], 30, "sub1", subscription_expiration_date=exp, is_recurring=True, is_first_recurring=True)
    assert item(c, h, "ai")["owned"]["until"] == exp
    pay(app, BUYER, inv["payload"], 30, "sub2", subscription_expiration_date=exp + 30 * 86400, is_recurring=True)
    assert item(c, h, "ai")["owned"]["until"] == exp + 30 * 86400
    assert c.post("/api/store/ai/renewal", headers=h, json={"cancel": True}).json()["ok"]
    edit = [p for m, p in calls if m == "editUserStarSubscription"][-1]
    assert edit["is_canceled"] is True and edit["telegram_payment_charge_id"] == "sub2"
    assert item(c, h, "ai")["owned"]["canceled"] is True
    app.db._q("UPDATE entitlements SET until=? WHERE tg_id=?", (int(time.time()) - 1, BUYER))   # expired
    assert item(c, h, "ai")["state"] == "buy"


def test_owner_gifts_and_hides(yan):
    app, c, _ = yan
    adm = session(app, OWNER, ADMIN)
    h = session(app, BUYER, APP)
    c.put(f"https://{ADMIN}/api/prices/music", headers=adm, json={"buy": 100, "listed": True})
    assert c.post(f"https://{ADMIN}/api/users/{BUYER}/grant", headers=adm, json={"app": "music", "term": "forever"}).json()["ok"]
    it = item(c, h, "music")
    assert it["state"] == "open" and it["owned"]["gift"] and it["installed"]
    c.post(f"https://{ADMIN}/api/users/{BUYER}/grant", headers=adm, json={"app": "music", "term": "revoke"})
    assert item(c, h, "music")["state"] == "buy"
    c.post(f"https://{ADMIN}/api/users/{BUYER}/grant", headers=adm, json={"app": "drive", "term": "7"})
    assert 6 * 86400 < item(c, h, "drive")["owned"]["until"] - time.time() <= 7 * 86400
    c.put(f"https://{ADMIN}/api/prices/site", headers=adm, json={"buy": 0, "listed": False})
    assert "site" not in {x["id"] for x in c.get("/api/store", headers=h).json()["apps"]}
    assert all(x["state"] == "open" for x in c.get("/api/store", headers=session(app, OWNER, APP)).json()["apps"])
