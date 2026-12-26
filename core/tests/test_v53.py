"""Questionnaires by link at forms.<domain>/<id> (core/yanos_core/forms.py, forms/*.json): open to anyone with the
link, a deadline and a cap on answers, answers to the owner in Telegram as JSON and in the admin."""
import json
import time

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import forms as F
from yanos_core.app import YanOS
from yanos_core.config import Config

FORMS = "https://forms.example.test"


@pytest.fixture
def y(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=1, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path / "projects",
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "releases.json",
                 background=False, bot_token=BOT_TOKEN, master_key=b"k" * 32)
    app = YanOS(cfg)
    sent = []

    async def send_file(chat_id, name, content, mime, caption=""):
        sent.append({"chat": chat_id, "name": name, "data": json.loads(content), "caption": caption})
    app.bot.send_file = send_file
    app.bot.enabled = True
    with TestClient(app, base_url=FORMS) as client:
        yield app, client, sent


def answer(app, lid, answers, age=600, **extra):
    return {"ticket": app.forms.ticket(lid, int(time.time()) - age), "lang": "ru", "answers": answers, **extra}


def test_shipped_forms_are_sound():
    forms = F.load_forms()
    assert {"career", "brief"} <= set(forms)
    for f in forms.values():
        keys = [it["key"] for _, it in F.items(f)]
        assert len(keys) == len(set(keys)), f["id"]
        for s, it in F.items(f):
            for field in ("q", "hint", "placeholder", "lo", "hi", "criteria"):
                if isinstance(it.get(field), list):
                    assert len(it[field]) == len(f["langs"]), (f["id"], it["key"], field)
            kind = it.get("kind") if it["type"] == "task" else it["type"]
            assert kind in ("single", "multi", "scale", "text", "number", "info"), it["key"]
            if kind in ("single", "multi"):
                vals = [o["v"] for o in it["options"]]
                assert len(vals) == len(set(vals)) and all(len(o["t"]) == len(f["langs"]) for o in it["options"]), it["key"]
                a = it.get("answer")
                assert a is None or set(a if isinstance(a, list) else [a]) <= set(vals), it["key"]
    career = forms["career"]
    assert career["langs"] == ["ru", "uk"] and sum(1 for _ in F.items(career)) >= 100
    assert forms["brief"]["langs"] == ["en", "pl", "ru", "uk"]
    # no personal data asked in the career form
    assert not {"name", "age", "age_range", "legal_status", "contact", "country_city"} & {it["key"] for _, it in F.items(career)}


def test_a_link_opens_the_form_without_the_answers(y):
    app, c, _ = y
    assert not (app.cfg.data_dir / "forms.db").exists()                  # nothing opened while the core starts
    link = app.forms.create("career", "Тест", days=3, max_answers=5)
    assert link["url"] == f"{FORMS}/{link['id']}" and len(link["id"]) >= 24
    page = c.get(f"/{link['id']}")
    assert page.status_code == 200 and "/f.js?v=" in page.text and "script-src 'self'" in page.headers["content-security-policy"]
    assert "set-cookie" not in page.headers
    r = c.get(f"/api/{link['id']}").json()
    assert r["state"] == "open" and r["ticket"] and r["expires"] - r["now"] > 2.9 * 86400
    text = json.dumps(r["form"])
    assert '"answer"' not in text and '"accept"' not in text and '"criteria"' not in text and '"ai"' not in r["form"]
    assert c.get("/api/" + "x" * 24).status_code == 404 and c.get("/").status_code == 404
    assert c.get("/f.js").status_code == 200
    terms = c.get("/terms")
    assert terms.status_code == 200 and "Terms of use" in terms.text and "/f.css?v=" in terms.text
    assert 'id="site"' in page.text and "Powered by" in page.text


def test_an_answer_goes_to_the_owner_as_json(y):
    app, c, sent = y
    lid = app.forms.create("career", "Вадим", max_answers=2)["id"]
    body = answer(app, lid, {"situation": "work_non_it", "situation__other": "<b>курьер</b>", "it_exp": "work",
                             "it_tech": ["linux", "routers", "nope"], "motivation": 9, "log_01": "30", "net_04": "443",
                             "lin_01": "  LS -la ", "net_03": "__idk__", "ai_05": "Помоги: Windows пишет ошибку 0x80070005",
                             "unknown_key": "x", "goal_6m": "<script>alert(1)</script>"}, time={"log_01": 12})
    assert c.post(f"/api/{lid}", json=body).json() == {"ok": True}
    assert len(sent) == 1 and sent[0]["chat"] == 1 and sent[0]["name"].endswith("-1.json") and "Вадим" in sent[0]["caption"]
    d = sent[0]["data"]
    by = {a["key"]: a for a in d["answers"]}
    assert by["situation"]["answer"] == "Работаю не в IT" and by["situation"]["other"] == "<b>курьер</b>"
    assert by["it_tech"]["value"] == ["linux", "routers"] and "unknown_key" not in by
    assert by["goal_6m"]["value"] == "<script>alert(1)</script>"          # kept as text; never rendered as HTML
    assert by["motivation"]["value"] == 9
    tasks = {t["key"]: t for t in d["tasks"]}
    assert tasks["log_01"]["correct"] is True and tasks["log_01"]["time_sec"] == 12
    assert tasks["lin_01"]["correct"] is True and tasks["net_04"]["correct"] is True
    assert tasks["net_03"]["idk"] and tasks["net_03"]["correct"] is False
    assert tasks["ai_05"]["correct"] is None and tasks["ai_05"]["criteria"]
    assert "net_01" in tasks                                                  # the IT tasks are shown: IT experience
    assert d["scores"]["networks"]["correct"] == 1 and d["scores"]["networks"]["idk"] >= 1
    assert d["for_ai"] and d["language"] == "ru" and d["link"]["label"] == "Вадим" and d["duration_min"] == 10
    # the admin has it too
    assert len(app.forms._rows(lid)) == 1


def test_branching_hides_what_does_not_apply(y):
    app, c, sent = y
    lid = app.forms.create("career")["id"]
    c.post(f"/api/{lid}", json=answer(app, lid, {"it_exp": "no", "it_years": "7p", "log_01": "31"}))
    d = sent[0]["data"]
    assert "it_years" not in {a["key"] for a in d["answers"]}                # section "it" needs IT experience
    assert not {"net_01", "sec_02"} & {t["key"] for t in d["tasks"]}
    assert {t["key"]: t for t in d["tasks"]}["log_01"]["correct"] is False


def test_spam_and_limits(y):
    app, c, sent = y
    lid = app.forms.create("brief", max_answers=2)["id"]
    ok = {"biz_what": "Пекарня"}
    assert c.post(f"/api/{lid}", json=answer(app, lid, ok, age=5)).json() == {"ok": True}         # too fast: a bot
    assert c.post(f"/api/{lid}", json=answer(app, lid, ok, website="http://spam")).json() == {"ok": True}  # honeypot
    assert not sent and not app.forms._rows(lid)
    app.forms._hits.clear()
    assert c.post(f"/api/{lid}", json={**answer(app, lid, ok), "ticket": "1.abc"}).status_code == 400
    assert c.post(f"/api/{lid}", json=answer(app, lid, {"nope": "x"})).status_code == 400          # nothing answered
    app.forms._hits.clear()
    assert c.post(f"/api/{lid}", json=answer(app, lid, ok)).status_code == 200
    assert c.post(f"/api/{lid}", json=answer(app, lid, ok)).status_code == 200
    assert c.post(f"/api/{lid}", json=answer(app, lid, ok)).json() == {"error": "full"}            # the cap
    assert c.get(f"/api/{lid}").json()["state"] == "full" and len(sent) == 2
    more = [app.forms.create("brief")["id"] for _ in range(2)]                                    # one address: 3 an hour
    assert c.post(f"/api/{more[0]}", json=answer(app, more[0], ok)).status_code == 200
    assert c.post(f"/api/{more[1]}", json=answer(app, more[1], ok)).status_code == 429


def test_deadline_and_closing(y):
    app, c, _ = y
    lid = app.forms.create("brief")["id"]
    app.forms.db._q("UPDATE links SET expires=? WHERE id=?", (int(time.time()) - 1, lid))
    r = c.get(f"/api/{lid}").json()
    assert r["state"] == "expired" and "ticket" not in r
    assert c.post(f"/api/{lid}", json=answer(app, lid, {"biz_what": "x"})).status_code == 410
    lid2 = app.forms.create("brief")["id"]
    app.forms.db._q("UPDATE links SET closed=1 WHERE id=?", (lid2,))
    assert c.get(f"/api/{lid2}").json()["state"] == "closed"


def test_the_admin_side_is_for_the_owner_only(y):
    app, c, _ = y
    lid = app.forms.create("brief")["id"]
    admin = "https://yanos-abc12345.example.test"
    for path in ("/api/forms", f"/api/forms/{lid}", f"/api/forms/{lid}/all.json", f"/api/forms/{lid}/1.json"):
        assert c.get(admin + path).status_code == 404
    assert c.get(f"{FORMS}/api/forms").status_code == 404                # not on the public host either
