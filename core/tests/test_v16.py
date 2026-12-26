"""Work: exchange rates for converting pay into the Finance currency (cached, never asked on every request)."""
import json
import time

from test_v8 import A, login, yan  # noqa: F401  (fixture)


def test_rates_are_cached(yan):
    app, c = yan
    app.db.kv_set("ecb_rates", json.dumps({"at": int(time.time()), "date": "2026-10-09", "rates": {"EUR": 1.0, "PLN": 4.3, "USD": 1.1}}))
    r = c.get("/api/rates", headers=login(app, A)).json()
    assert r["base"] == "EUR" and r["rates"]["PLN"] == 4.3 and r["date"] == "2026-10-09"
    assert any(a.id == "work" for a in __import__("yanos_core.apps", fromlist=["BUILTIN"]).BUILTIN)
