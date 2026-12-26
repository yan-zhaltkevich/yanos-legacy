"""The owner's Plex library: the "Plex" Drive folder served to the Pi's rclone mount (plexsrc.py)."""
import json
import re
import time

import httpx
from starlette.testclient import TestClient

from test_v8 import A, OWNER, yan  # noqa: F401  (fixture)
from yanos_core import plexsrc
from yanos_core.launcher import PART


def _file(app, owner, fid, name, folder, parts=None, size=None, data=b""):
    meta = {"parts": parts} if parts else {}
    app.db.add_file({"id": fid, "owner": owner, "kind": "drive", "name": name, "size": size if size is not None else len(data),
                     "mime": "video/mp4", "folder": folder, "tg_file_id": (parts or [f"tg-{fid}"])[0], "tg_unique_id": fid,
                     "meta": json.dumps(meta), "created_at": int(time.time())})


def _setup(app, monkeypatch):
    blobs = {}
    big = bytes(range(256)) * ((PART * 2 + 1000) // 256 + 1)
    big = big[:PART * 2 + 1000]                                   # three parts, the last one short
    parts = ["p0", "p1", "p2"]
    for i, pid in enumerate(parts):
        blobs[pid] = big[i * PART:(i + 1) * PART]
    _file(app, OWNER, "ep1", "Show - s01e01.mp4", "Plex/Сериалы/Show/Season 01", parts=parts, size=len(big))
    _file(app, OWNER, "ep2", "Show - s01e02.mp4", "Plex/Сериалы/Show/Season 01", data=b"x" * 10)
    _file(app, OWNER, "film", "Film (1999).mp4", "Plex/Фильмы", data=b"film-bytes")
    blobs["tg-ep2"], blobs["tg-film"] = b"x" * 10, b"film-bytes"
    _file(app, OWNER, "other", "secret.txt", "Docs", data=b"no")       # the owner's file outside Plex
    _file(app, A, "foreign", "theirs.mp4", "Plex", data=b"theirs")    # someone else's "Plex" folder
    blobs["tg-other"], blobs["tg-foreign"] = b"no", b"theirs"

    async def file_url(fid):
        return f"https://tg.test/{fid}"
    app.bot.file_url = file_url
    calls = []

    def handler(req):                                              # Telegram's file server: honours Range
        fid = req.url.path.strip("/")
        calls.append(fid)
        data = blobs[fid]
        m = re.fullmatch(r"bytes=(\d+)-(\d+)", req.headers.get("range", ""))
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            return httpx.Response(206, content=data[a:b + 1])
        return httpx.Response(200, content=data)
    app.plexsrc.stream._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    prefetched = []
    monkeypatch.setattr(plexsrc, "read_ahead", lambda path, limit: prefetched.append(str(path).replace("\\", "/")))
    return big, calls, prefetched


def test_plex_library_listing_ranges_and_guard(yan, monkeypatch):
    app, _ = yan
    big, calls, prefetched = _setup(app, monkeypatch)
    monkeypatch.setattr(plexsrc, "PLAYING", PART * 2 + 500)                # the test file is smaller than a real film
    auth = {"authorization": f"Bearer {plexsrc.token(app.cfg.master_key)}"}
    with TestClient(app, base_url="http://127.0.0.1:7000", client=("127.0.0.1", 50000)) as c:
        # not from the Pi itself, or through the tunnel, or without the token: nothing is there
        assert c.get("/_yanos/plexsrc/").status_code == 404
        assert c.get("/_yanos/plexsrc/", headers={**auth, "cf-connecting-ip": "1.2.3.4"}).status_code == 404
        assert c.get("/_yanos/plexsrc/", headers={**auth, "host": "os.example.test"}).status_code == 404
        assert c.get("/_yanos/plexsrc/", headers={"authorization": "Bearer nope"}).status_code == 404
        root = c.get("/_yanos/plexsrc/", headers=auth).text
        assert 'href="%D0%A1%D0%B5%D1%80%D0%B8%D0%B0%D0%BB%D1%8B/"' in root and "Фильмы/" in root
        assert "secret" not in root and "theirs" not in root and "Docs" not in root
        season = c.get("/_yanos/plexsrc/Сериалы/Show/Season 01/", headers=auth).text
        assert "Show - s01e01.mp4" in season and "Show - s01e02.mp4" in season
        assert c.get("/_yanos/plexsrc/Docs/secret.txt", headers=auth).status_code == 404
        assert c.get("/_yanos/plexsrc/../Docs/secret.txt", headers=auth).status_code == 404
        h = c.head("/_yanos/plexsrc/Фильмы/Film (1999).mp4", headers=auth)
        assert h.status_code == 200 and h.headers["content-length"] == "10" and h.headers["accept-ranges"] == "bytes"
        assert c.get("/_yanos/plexsrc/Фильмы/Film (1999).mp4", headers=auth).content == b"film-bytes"
        # a range across two Telegram parts comes back exact
        ep = "/_yanos/plexsrc/Сериалы/Show/Season 01/Show - s01e01.mp4"
        a, b = PART - 100, PART + 99
        r = c.get(ep, headers={**auth, "range": f"bytes={a}-{b}"})
        assert r.status_code == 206 and r.content == big[a:b + 1] and r.headers["content-range"] == f"bytes {a}-{b}/{len(big)}"
        assert c.get(ep, headers={**auth, "range": f"bytes={len(big)}-"}).status_code == 416
        assert prefetched == []                                          # nothing past the start yet: a scan, not playback
        r = c.get(ep, headers={**auth, "range": f"bytes={plexsrc.PLAYING}-{plexsrc.PLAYING + 10}"})
        assert r.content == big[plexsrc.PLAYING:plexsrc.PLAYING + 11]
        time.sleep(0.2)
        assert prefetched and prefetched[0].endswith("Сериалы/Show/Season 01/Show - s01e02.mp4")   # the next episode
        assert set(calls) >= {"p0", "p1", "p2"}                          # only the parts a range touches
        assert c.get(ep, headers={**auth, "range": "bytes=-500"}).content == big[-500:]
        app.db._q("DELETE FROM files WHERE folder='Plex/Фильмы'")
        assert c.get("/_yanos/plexsrc/Фильмы/", headers=auth).status_code == 200          # empty, but there for Plex
        assert "Фильмы/" in c.get("/_yanos/plexsrc/", headers=auth).text


def test_plex_token_differs_from_other_keys(yan):
    app, _ = yan
    from yanos_core.security import derive_key
    t = plexsrc.token(app.cfg.master_key)
    assert len(t) == 64 and t != derive_key(app.cfg.master_key, "play:v1").hex()


def test_drive_plays_big_files_by_range_without_copying(yan, monkeypatch):
    app, c = yan
    from test_v8 import login
    big, calls, _ = _setup(app, monkeypatch)
    app.launcher.tgstream._client = app.plexsrc.stream._client
    h = login(app, OWNER)
    a, b = PART * 2 - 10, PART * 2 + 9
    r = c.get("/api/files/ep1/content", headers={**h, "range": f"bytes={a}-{b}"})
    assert r.status_code == 206 and r.content == big[a:b + 1] and "sandbox" in r.headers["content-security-policy"]
    assert not app.launcher.cache.cached("ep1")                          # nothing joined onto the SD card
    assert c.post("/api/files/ep1/warm", headers=h).json()["ready"] is True
    assert c.get("/api/files/ep1/content", headers=login(app, A)).status_code == 404   # someone else's file
