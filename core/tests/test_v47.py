"""The owner's browser (browser.py): its own address, owner only, the Wisp relay never reaches home, downloads into Drive."""
import asyncio
import json
import struct
import time

import httpx
from starlette.testclient import TestClient

from test_v8 import A, OWNER, login, yan  # noqa: F401  (fixture)
from yanos_core import browser as B

HOST = "browse.example.test"


def _seat(app, c):
    url = c.post("/api/browser/ticket", headers=login(app, OWNER), json={}).json()["url"]
    assert url.startswith(f"https://{HOST}/?t=")
    r = c.get("/" + url.split("/", 3)[3], headers={"host": HOST}, follow_redirects=False)
    assert r.status_code == 302
    cookie = f"{B.COOKIE}={r.cookies[B.COOKIE]}"
    c.cookies.clear()
    return {"host": HOST, "cookie": cookie}


def test_only_the_owner_and_only_its_own_address(yan):
    app, c = yan
    assert c.post("/api/browser/ticket", headers=login(app, A), json={}).status_code == 404     # nobody else gets in
    app.db.set_access("browser", [("all", 0)])                                                # not even with a rule
    assert c.post("/api/browser/ticket", headers=login(app, A), json={}).status_code == 404
    assert "browser" not in [a["id"] for a in c.get("/api/apps", headers=login(app, A)).json()["apps"]]
    assert "browser" not in [a["id"] for a in c.get("/api/store", headers=login(app, A)).json()["apps"]]
    assert c.get("/", headers={"host": HOST}).status_code == 403
    seat = _seat(app, c)
    page = c.get("/", headers=seat)
    assert page.status_code == 200 and "frame-ancestors https://os.example.test" in page.headers["content-security-policy"]
    assert "__API_TOKEN__" not in page.text and "scramjet" in page.text
    sw = c.get("/sw.js", headers=seat)
    assert sw.status_code == 200 and sw.headers["service-worker-allowed"] == "/" and "importScripts" in sw.text
    assert c.get("/vendor/scramjet/scramjet.wasm.wasm", headers=seat).headers["content-type"] == "application/wasm"
    assert c.get("/vendor/../browser.py", headers=seat).status_code == 404
    # the page's API wants the token written into the page (a proxied site's script does not have it)
    assert c.get("/api/jobs", headers=seat).status_code == 403
    token = page.text.split('const TOKEN = "')[1].split('"')[0]
    assert c.get("/api/jobs", headers={**seat, "x-yanos-browser": token}).json() == {"jobs": []}
    assert "Plex/Фильмы" in c.get("/api/folders", headers={**seat, "x-yanos-browser": token}).json()["folders"]


def test_public_addresses_only():
    for ip in ("127.0.0.1", "10.42.0.145", "192.168.0.137", "169.254.1.1", "100.64.0.1", "::1", "fe80::1", "0.0.0.0", "::ffff:127.0.0.1"):
        assert not B.public_ip(ip), ip
    assert B.public_ip("1.1.1.1") and B.public_ip("2606:4700:4700::1111")
    assert asyncio.run(B.resolve_public("localhost", 80)) == []


def test_wisp_relays_tcp_and_refuses_home(yan, monkeypatch):
    app, c = yan
    seat = _seat(app, c)

    async def echo(reader, writer):
        data = await reader.read(100)
        writer.write(b"echo:" + data)
        await writer.drain()
        writer.close()

    loop = asyncio.new_event_loop()
    server = loop.run_until_complete(asyncio.start_server(echo, "127.0.0.1", 0))
    port = server.sockets[0].getsockname()[1]
    import threading
    threading.Thread(target=loop.run_forever, daemon=True).start()

    async def fake_resolve(host, p):                 # "example.org" stands for a public site in this test
        return ["127.0.0.1"] if host == "example.org" else []
    monkeypatch.setattr(B, "resolve_public", fake_resolve)
    with c.websocket_connect("/wisp/", headers={"host": HOST, "cookie": seat["cookie"]}) as ws:
        first = ws.receive_bytes()
        assert first[0] == 0x03 and struct.unpack("<I", first[5:9])[0] == B.WISP_BUFFER
        ws.send_bytes(struct.pack("<BIBH", 0x01, 1, 0x01, port) + b"example.org")
        ws.send_bytes(struct.pack("<BI", 0x02, 1) + b"hi")
        got = b""
        while True:
            pkt = ws.receive_bytes()
            if pkt[0] == 0x02 and struct.unpack("<I", pkt[1:5])[0] == 1:
                got += pkt[5:]
            if pkt[0] == 0x04:
                break
        assert got == b"echo:hi"
        ws.send_bytes(struct.pack("<BIBH", 0x01, 2, 0x01, 22) + b"192.168.0.1")          # home: refused
        pkt = ws.receive_bytes()
        assert pkt[0] == 0x04 and struct.unpack("<I", pkt[1:5])[0] == 2 and pkt[5] == 0x48
    loop.call_soon_threadsafe(loop.stop)
    # no seat: no relay
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/wisp/", headers={"host": HOST}) as ws:
            ws.receive_bytes()


def test_download_goes_into_drive_in_parts(yan, monkeypatch):
    app, c = yan
    seat = _seat(app, c)
    page = c.get("/", headers=seat).text
    token = page.split('const TOKEN = "')[1].split('"')[0]
    monkeypatch.setattr(B, "PART", 1000)
    big = bytes(range(256)) * 10                                       # 2560 bytes: three parts of 1000
    seen = {}

    def handler(req):
        seen["cookie"], seen["referer"] = req.headers.get("cookie"), req.headers.get("referer")
        if req.url.path == "/go":
            return httpx.Response(302, headers={"location": "https://files.example.org/film.mp4"})
        return httpx.Response(200, content=big, headers={"content-type": "video/mp4", "content-length": str(len(big))})
    real_client = httpx.AsyncClient
    monkeypatch.setattr(B.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))

    async def public(host, port):
        return ["93.184.216.34"]
    monkeypatch.setattr(B, "resolve_public", public)
    uploads = []

    async def upload(uid, kind, name, data, mime):
        uploads.append((uid, name, data))
        return {"message_id": 1, "document": {"file_id": f"F{len(uploads)}", "file_unique_id": "u", "file_name": name, "file_size": len(data)}}
    app.bot.upload = upload
    refreshed = []

    async def refresh():
        refreshed.append(1)
    app.plexsrc.refresh = refresh
    r = c.post("/api/save", headers={**seat, "x-yanos-browser": token},
               json={"url": "https://site.example.org/go", "name": "Брат (1997).mp4", "folder": "Plex/Фильмы", "cookie": "s=1", "referer": "https://site.example.org/"})
    jid = r.json()["job"]["id"]
    for _ in range(50):
        job = next(j for j in c.get("/api/jobs", headers={**seat, "x-yanos-browser": token}).json()["jobs"] if j["id"] == jid)
        if job["status"] != "running":
            break
        time.sleep(0.05)
    assert job["status"] == "done", job
    assert [u[2] for u in uploads] == [big[:1000], big[1000:2000], big[2000:]] and all(u[0] == OWNER for u in uploads)
    assert seen == {"cookie": "s=1", "referer": "https://site.example.org/"}
    f = next(x for x in app.db.files(OWNER, "drive") if x["name"] == "Брат (1997).mp4")
    assert f["folder"] == "Plex/Фильмы" and f["size"] == len(big) and json.loads(f["meta"])["parts"] == ["F1", "F2", "F3"]
    assert refreshed == [1]                                             # Plex looks at its library again
    # an address at home: refused before any request
    async def private(host, port):
        return []
    monkeypatch.setattr(B, "resolve_public", private)
    r = c.post("/api/save", headers={**seat, "x-yanos-browser": token}, json={"url": "http://192.168.0.1/router.cfg", "folder": "x"})
    jid = r.json()["job"]["id"]
    for _ in range(50):
        job = next(j for j in c.get("/api/jobs", headers={**seat, "x-yanos-browser": token}).json()["jobs"] if j["id"] == jid)
        if job["status"] != "running":
            break
        time.sleep(0.05)
    assert job["status"] == "error" and job["error"] == "blocked_address"
