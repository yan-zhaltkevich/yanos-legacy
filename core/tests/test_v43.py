"""The store: who SEES an app is separate from who USES it (showing Drive+ to a group no longer gives it away);
flags on cards (Beta, In development…); the friend's game first in the games carousel with its name in every
language; a developer sees visitors and the process of the projects they look after."""
import json
from pathlib import Path

from test_v8 import APP, login, yan  # noqa: F401  (fixture)
from test_v42 import ADMIN, OWNER, admin_h
from yanos_core import apps as A

U = 9009


def store(c, h):
    return {a["id"]: a for a in c.get("/api/store", headers=h).json()["apps"]}


def test_seeing_is_not_using(yan):
    app, c = yan
    h, ah = login(app, U), admin_h(app)
    app.db.set_app_price("storage", 0, 50, True, True)                            # Drive+: a subscription
    gid = c.post(f"https://{ADMIN}/api/groups", headers=ah, json={"name": "Family"}).json().get("id") or app.db.groups()[0]["id"]
    c.post(f"https://{ADMIN}/api/groups/{gid}/members", headers=ah, json={"tg_id": U, "member": True})
    # only some people see Drive+: a stranger does not see it, a family member sees it and may buy it — not use it
    c.put(f"https://{ADMIN}/api/access/storage", headers=ah, json={"visible": [{"kind": "group", "target": gid}]})
    s = store(c, h)
    assert s["storage"]["state"] == "buy"
    stranger = login(app, U + 1)
    assert "storage" not in store(c, stranger)
    # giving it is the other list
    c.put(f"https://{ADMIN}/api/access/storage", headers=ah, json={"rules": [{"kind": "group", "target": gid}]})
    assert store(c, h)["storage"]["state"] == "open"
    acc = {a["id"]: a for a in c.get(f"https://{ADMIN}/api/access", headers=ah).json()["apps"]}
    assert acc["storage"]["visible"] == [{"kind": "group", "target": gid}] and acc["storage"]["rules"] == [{"kind": "group", "target": gid}]
    # nobody in «see» = everybody sees
    c.put(f"https://{ADMIN}/api/access/storage", headers=ah, json={"visible": []})
    assert "storage" in store(c, stranger)


def test_flags_and_the_friends_game(yan):
    app, c = yan
    h, ah = login(app, U), admin_h(app)
    s = store(c, h)
    assert s["realms"]["badge"] == "dev" and s["shadow"]["badge"] == "beta"           # the defaults
    c.put(f"https://{ADMIN}/api/store-meta/realms", headers=ah, json={"badge": "beta"})
    assert store(c, h)["realms"]["badge"] == "beta"
    c.put(f"https://{ADMIN}/api/store-meta/realms", headers=ah, json={"badge": "nonsense"})
    assert store(c, h)["realms"]["badge"] == ""
    assert A.DEFAULT_PROMOS["p.myob"][1] == 0                                           # first in the games carousel
    strings = json.loads((Path(A.__file__).parent / "strings.json").read_text(encoding="utf-8"))
    for k in ("app.p.myob.title", "app.p.myob.desc", "app.p.myob-admin.title", "badge.dev"):
        assert set(strings[k]) == {"en", "pl", "ru", "uk"}


def test_developer_sees_their_project(yan):
    app, c = yan
    h, ah = login(app, U), admin_h(app)
    app.launcher.devs.set_dev(U, True, OWNER)
    app.launcher.devs.set_project_devs("p.myob", [U])
    import datetime as dt
    day = dt.date.today().isoformat()
    for who in (1, 2, 3):
        app.db._q("INSERT INTO app_time(day, tg_id, app, seconds) VALUES (?,?,?,?)", (day, who, "p.myob", 600))
    home = c.get("/api/dev", headers=h).json()
    p = home["projects"][0]
    assert p["app"] == "p.myob" and p["today"] == 3 and p["week"] == 3 and p["minutes_week"] == 30 and len(p["daily"]) == 14
    other = login(app, U + 2)
    app.launcher.devs.set_dev(U + 2, True, OWNER)
    assert c.get("/api/dev", headers=other).json()["projects"] == []                    # only their own projects


def test_three_steps_see_get_use(yan):
    app, c = yan
    h, ah = login(app, U), admin_h(app)
    assert store(c, h)["finance"]["state"] == "locked"                                   # a free app nobody may get yet
    c.put(f"https://{ADMIN}/api/access/finance", headers=ah, json={"acquire": [{"kind": "all"}]})
    assert store(c, h)["finance"]["state"] == "get"
    assert c.post("/api/store/finance/get", headers=h, json={}).json()["ok"]
    s = store(c, h)["finance"]
    assert s["state"] == "open" and s["owned"]["kind"] == "free"                         # on their account now
    assert c.post("/api/store/notes/get", headers=h, json={}).status_code == 403          # not allowed to get that one
    # the owner takes it back on the person's page
    c.post(f"https://{ADMIN}/api/users/{U}/apps", headers=ah, json={"revoke": ["finance"]})
    assert store(c, h)["finance"]["state"] == "get"
    # a paid app with a «may get» list: only those may buy it, the others see a lock
    app.db.set_app_price("calories", 50, 0, False, True)
    c.put(f"https://{ADMIN}/api/access/calories", headers=ah, json={"acquire": [{"kind": "user", "target": U + 5}]})
    assert store(c, h)["calories"]["state"] == "locked"
