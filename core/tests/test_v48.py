"""The owner's torrents (torrents.py): added paused, size checked, downloaded, files into Drive with folders, data removed."""
import asyncio
import json

from test_v8 import OWNER, login, yan  # noqa: F401  (fixture)
from test_v47 import _seat
from yanos_core import torrents as T

H = "a" * 40


class FakeTransmission:
    def __init__(self, base, files, size):
        self.base, self.files, self.size = base, files, size
        self.calls, self.pct, self.meta = [], 0.0, 0.0

    async def __call__(self, method, **a):
        self.calls.append(method)
        if method == "torrent-add":
            return {"torrent-added": {"hashString": H, "name": "Show"}}
        if method == "torrent-get":
            return {"torrents": [{"hashString": H, "name": "Show", "percentDone": self.pct, "rateDownload": 10,
                                  "totalSize": self.size, "sizeWhenDone": self.size, "metadataPercentComplete": self.meta,
                                  "error": 0, "downloadDir": str(self.base), "files": self.files}]}
        return {}


def test_torrent_into_drive(yan, monkeypatch, tmp_path):
    app, c = yan
    monkeypatch.setenv("TORRENT_RPC_PASSWORD", "x")
    monkeypatch.setattr(T, "DATA", tmp_path)
    monkeypatch.setattr(T, "KEEP_FREE", 0)                  # tmp_path may be a small tmpfs (the Pi)
    season = tmp_path / "Show" / "Season 1"
    season.mkdir(parents=True)
    (season / "e01.mkv").write_bytes(b"1" * 2500)
    (tmp_path / "Show" / "info.nfo").write_bytes(b"skip me")
    files = [{"name": "Show/Season 1/e01.mkv", "length": 2500}, {"name": "Show/info.nfo", "length": 7}]
    tr = FakeTransmission(tmp_path, files, 2507)
    monkeypatch.setattr(app.torrents, "rpc", tr)
    monkeypatch.setattr("yanos_core.drivesave.PART", 1000)
    uploads, refreshed = [], []

    async def upload(uid, kind, name, data, mime):
        uploads.append(name)
        return {"message_id": 1, "document": {"file_id": f"F{len(uploads)}", "file_unique_id": "u", "file_name": name, "file_size": len(data)}}
    app.bot.upload = upload

    async def refresh():
        refreshed.append(1)
    app.plexsrc.refresh = refresh

    seat = _seat(app, c)
    token = c.get("/", headers=seat).text.split('const TOKEN = "')[1].split('"')[0]
    hdr = {**seat, "x-yanos-browser": token}
    assert c.post("/api/torrent", headers=hdr, json={"magnet": "http://nope", "folder": "x"}).status_code == 400
    r = c.post("/api/torrent", headers=hdr, json={"magnet": "magnet:?xt=urn:btih:" + H, "folder": "Plex/Сериалы"})
    assert r.json()["torrent"]["status"] == "metadata"
    assert c.get("/api/torrents", headers=hdr).json()["enabled"] is True

    async def steps():
        t = app.torrents
        await t.tick()                                  # no file list yet: still waiting
        assert t.jobs()[0]["status"] == "metadata" and "torrent-start" not in tr.calls
        tr.meta = 1.0
        await t.tick()
        assert t.jobs()[0]["status"] == "downloading" and "torrent-start" in tr.calls
        tr.pct = 0.5
        await t.tick()
        assert t.jobs()[0]["done"] == 1253
        tr.pct = 1.0
        await t.tick()                                  # finished: stopped (no seeding), upload starts
        assert "torrent-stop" in tr.calls
        for _ in range(600):                            # the Pi runs these tests too: give it time
            await asyncio.sleep(0.05)
            if t.jobs()[0]["status"] != "uploading":
                break
    asyncio.run(steps())
    job = app.torrents.jobs()[0]
    assert job["status"] == "done", job
    assert tr.calls[-1] == "torrent-remove"                                       # the Pi's copy is deleted
    f = next(x for x in app.db.files(OWNER, "drive") if x["name"] == "e01.mkv")
    assert f["folder"] == "Plex/Сериалы/Season 1" and len(json.loads(f["meta"])["parts"]) == 3
    assert not any("nfo" in u for u in uploads) and refreshed == [1]


def test_too_large_is_refused(yan, monkeypatch, tmp_path):
    app, c = yan
    monkeypatch.setenv("TORRENT_RPC_PASSWORD", "x")
    monkeypatch.setattr(T, "DATA", tmp_path)
    tr = FakeTransmission(tmp_path, [], T.MAX_TORRENT + 1)
    tr.meta = 1.0
    monkeypatch.setattr(app.torrents, "rpc", tr)

    async def go():
        await app.torrents.add("x", magnet="magnet:?xt=urn:btih:" + H)
        await app.torrents.tick()
    asyncio.run(go())
    job = app.torrents.jobs()[0]
    assert job["status"] == "error" and job["error"] == "too_large" and tr.calls[-1] == "torrent-remove"


def test_not_installed(yan, monkeypatch):
    app, c = yan
    monkeypatch.delenv("TORRENT_RPC_PASSWORD", raising=False)
    seat = _seat(app, c)
    token = c.get("/", headers=seat).text.split('const TOKEN = "')[1].split('"')[0]
    hdr = {**seat, "x-yanos-browser": token}
    assert c.get("/api/torrents", headers=hdr).json() == {"enabled": False, "torrents": []}
    assert c.post("/api/torrent", headers=hdr, json={"magnet": "magnet:?xt=1"}).json()["error"] == "torrents_not_installed"
    assert c.get("/api/torrents", headers={"host": seat["host"]}).status_code in (403, 404)
