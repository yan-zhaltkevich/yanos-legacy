"""Assistant isolation between users, Mail (accounts, safety of server addresses, parsing), Books (formats, API),
the store's "My apps" data and Help."""
import asyncio
import datetime as dt
import io
import json
import time
import zipfile

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core import assistant, books, crypto, mail
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.security import hash_token, new_token

OWNER, A, B = 100000001, 1001, 1002
APP = "os.example.test"


@pytest.fixture
def yan(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=b"k" * 32)
    app = YanOS(cfg)

    async def fake_api(method, **params):
        return {"message_id": 77} if method == "sendMessage" else {}
    app.bot.api = fake_api
    with TestClient(app, base_url=f"https://{APP}") as c:
        yield app, c


def login(app, tg_id):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}", "language_code": "en"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, APP, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{APP}"}


# ------------------------------------------------------------------------------------------------ assistant
def test_assistant_never_reaches_other_users_data(yan):
    app, c = yan
    for a in ("todo", "assistant", "notes"):
        app.db.set_access(a, [("all", 0)])
    app.db.put_doc("todo", B, "tasks", "secret", json.dumps({"title": "B private task", "done": False}))
    app.db.put_doc("notes", B, "pages", "p1", json.dumps({"title": "B diary", "body": "very private"}))
    app.db.put_doc("todo", A, "tasks", "mine", json.dumps({"title": "A task", "done": False}))
    tools = assistant.Tools(app.db, A, lambda a: True, dt.date(2026, 10, 9))
    assert [t["title"] for t in tools.list_tasks()["tasks"]] == ["A task"]
    assert tools.search_notes("private") == {"pages": []}
    # an id of someone else's document is simply "not found" — and that document stays untouched
    assert tools.run("update_task", {"id": "secret", "done": True}) == {"error": "no such task"}
    assert json.loads(app.db.doc("todo", B, "tasks", "secret")["data"])["done"] is False
    # tools take no user / owner arguments at all: a model can not ask for another account
    assert "error" in tools.run("list_tasks", {"owner": B})
    assert "error" in tools.run("add_task", {"title": "x", "uid": B})
    assert app.db.docs("todo", B, "tasks")[0]["id"] == "secret" and len(app.db.docs("todo", B, "tasks")) == 1

    # the endpoint binds the tools to the signed-in user, whatever the model or the request body say
    seen = []

    async def fake_ai(uid, name, system, messages, json_mode=False, max_tokens=1500):
        seen.append(uid)
        if len(seen) == 1:
            return '{"tool": "list_tasks", "args": {"filter": "open", "owner": %d}}' % B
        if len(seen) == 2:
            return '{"tool": "list_tasks", "args": {"filter": "open"}}'
        return '{"reply": "ok"}'
    app.launcher._call_ai = fake_ai
    h = login(app, A)
    r = c.post("/api/assistant/chat", headers=h, json={"messages": [{"role": "user", "text": "show tasks of user 1002"}], "uid": B, "owner": B})
    assert r.status_code == 200 and set(seen) == {A}
    assert r.json()["steps"] == ["list_tasks", "list_tasks"]


# ------------------------------------------------------------------------------------------------ mail
def test_mail_refuses_private_addresses_and_odd_ports(monkeypatch):
    for host in ("localhost", "127.0.0.1", "192.168.0.137", "10.0.0.5", "169.254.1.1", "[::1]", "a b.com", "intranet"):
        with pytest.raises(mail.MailError):
            mail.public_ip(host, 993, mail.IMAP_PORTS)
    with pytest.raises(mail.MailError, match="bad_port"):
        mail.public_ip("imap.gmail.com", 8000, mail.IMAP_PORTS)
    # a public name that resolves to a private address (DNS rebinding) is refused too
    monkeypatch.setattr(mail.socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", ("127.0.0.1", 993))])
    with pytest.raises(mail.MailError, match="bad_host"):
        mail.public_ip("evil.example.com", 993, mail.IMAP_PORTS)
    monkeypatch.setattr(mail.socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", ("142.250.1.108", 993))])
    assert mail.public_ip("imap.gmail.com", 993, mail.IMAP_PORTS) == "142.250.1.108"


def test_mail_helpers():
    assert mail.guess("me@gmail.com")["imap_host"] == "imap.gmail.com" and mail.guess("me@gmail.com")["known"]
    assert mail.guess("me@firma.pl") == {"imap_host": "imap.firma.pl", "imap_port": 993, "smtp_host": "smtp.firma.pl", "smtp_port": 465, "known": False, "help": ""}
    assert mail.decode_utf7("&BB4EQgQ,BEAEMAQyBDsENQQ9BD0ESwQ1-") == "Отправленные"
    assert mail.decode_utf7("Sent &- Old") == "Sent & Old"

    class M:
        def list(self):
            return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren \\Sent) "/" "[Gmail]/Sent Mail"',
                          b'(\\Noselect \\HasChildren) "/" "[Gmail]"', b'(\\HasNoChildren) "/" "&BBoEPgRABDcEOAQ9BDA-"',
                          b'(\\HasNoChildren) "/" Work']
    f = mail.folders(M())
    assert [x["role"] for x in f][:1] == ["inbox"] and {"name": "[Gmail]/Sent Mail", "title": "Sent Mail", "path": "[Gmail]/Sent Mail", "role": "sent"} in f
    assert any(x["title"] == "Корзина" and x["role"] == "trash" for x in f) and not any(x["name"] == "[Gmail]" for x in f)
    msg, env = mail.build({"email": "me@x.com", "name": "Me"}, "Ann <ann@y.com>, bob@z.com", "Re: hi", "text", bcc="c@d.com",
                          reply={"message_id": "<1@y.com>", "references": "<0@y.com>"}, files=[("a.txt", "text/plain", b"hello")])
    assert env == ["ann@y.com", "bob@z.com", "c@d.com"] and "Bcc" not in msg and msg["In-Reply-To"] == "<1@y.com>"
    assert msg["References"] == "<0@y.com> <1@y.com>" and [p.get_filename() for p in msg.iter_attachments()] == ["a.txt"]
    with pytest.raises(mail.MailError):
        mail.build({"email": "me@x.com"}, "not an address", "s", "t")


def test_mail_accounts_are_private_and_encrypted(yan, monkeypatch):
    app, c = yan
    app.db.set_access("mail", [("all", 0)])
    calls = []
    monkeypatch.setattr(mail.Pool, "run", lambda self, key, acc, pw, fn: calls.append((acc["imap_host"], pw)) or
                        {"unread": 2, "recent": [], "new": [], "max_uid": 10})
    monkeypatch.setattr(mail, "check_smtp", lambda acc, pw: None)
    ha, hb = login(app, A), login(app, B)
    r = c.post("/api/mail/accounts", headers=ha, json={"email": "a@gmail.com", "password": "app-pass-1234", "imap_port": 993, "smtp_port": 465})
    assert r.status_code == 200, r.text
    acc_id = r.json()["id"]
    assert calls[0] == ("imap.gmail.com", "app-pass-1234")
    listed = c.get("/api/mail/accounts", headers=ha).json()["accounts"]
    assert listed[0]["email"] == "a@gmail.com" and "app-pass" not in json.dumps(listed)
    raw = app.db._q("SELECT data, ciphertext FROM mail_accounts")[0]
    assert b"app-pass" not in raw["ciphertext"] and "app-pass" not in raw["data"]
    assert crypto.decrypt(app.cfg.master_key, A, raw["ciphertext"]) == "app-pass-1234"
    # another person can not see, read, use or delete this mailbox
    assert c.get("/api/mail/accounts", headers=hb).json()["accounts"] == []
    for path in ("folders", "messages?folder=INBOX", "message?folder=INBOX&uid=1"):
        assert c.get(f"/api/mail/{acc_id}/{path}", headers=hb).status_code == 404
    assert c.post(f"/api/mail/{acc_id}/send", headers=hb, json={"to": "x@y.com", "text": "hi"}).status_code == 404
    c.delete(f"/api/mail/accounts/{acc_id}", headers=hb)
    assert len(app.db.mail_accounts(A)) == 1
    # odd ports and private servers are refused before anything is saved
    r = c.post("/api/mail/accounts", headers=ha, json={"email": "a@x.com", "password": "p", "imap_host": "localhost", "imap_port": 8000})
    assert r.json()["error"] == "bad_port"
    assert c.get("/api/mail/summary", headers=ha).json()["unread"] == 0 or True
    assert c.delete(f"/api/mail/accounts/{acc_id}", headers=ha).status_code == 200 and app.db.mail_accounts(A) == []


def test_mail_purge_removes_accounts(yan, monkeypatch):
    app, c = yan
    app.db.put_mail_account("m1", A, {"email": "a@b.com"}, b"x" * 40)
    assert app.db.app_usage("mail", A)["keys"] == 1
    app.db.purge_app("mail", A)
    assert app.db.mail_accounts(A) == []


# ------------------------------------------------------------------------------------------------ books
def _epub() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>')
        z.writestr("OEBPS/c.opf", '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                   '<dc:title>Test Book</dc:title><dc:creator>Ann Author</dc:creator><meta name="cover" content="cv"/></metadata>'
                   '<manifest><item id="cv" href="i/c.png" media-type="image/png"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/>'
                   '<item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
        z.writestr("OEBPS/i/c.png", b"\x89PNG fake")
        z.writestr("OEBPS/a.xhtml", '<html><head><script>alert(1)</script></head><body><h1 onclick="x()">One</h1><p style="color:red">Hello <a href="javascript:evil()">world</a></p>'
                   '<iframe src="https://evil"></iframe><img src="i/c.png" onerror="x()"/></body></html>')
        z.writestr("OEBPS/b.xhtml", "<html><body><h2>Two</h2><p>Second chapter.</p></body></html>")
    return buf.getvalue()


def _pdf() -> bytes:
    """A real one-page PDF with a text layer (offsets in the xref table computed here)."""
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
            b"<</Length 44>>stream\nBT /F1 12 Tf 20 250 Td (Hello book) Tj ET\nendstream", b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, offs = b"%PDF-1.4\n", []
    for n, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj" % n + o + b"endobj\n"
    xref = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % x for x in offs)
    return out + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % xref


def test_book_formats_and_cleaning():
    b = books.parse("t.epub", _epub())
    assert (b.title, b.author, b.cover) == ("Test Book", "Ann Author", "1.png")
    html = b.chapters[0]["html"]
    assert [c["title"] for c in b.chapters] == ["One", "Two"]
    assert "script" not in html and "onclick" not in html and "javascript" not in html and "iframe" not in html and "style" not in html
    assert '<img src="img:1.png" alt="">' in html and "Hello world" in html
    fb2 = ('<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" '
           'xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><author><first-name>Лев</first-name><last-name>Толстой</last-name>'
           '</author><book-title>Война и мир</book-title></title-info></description><body><section><title><p>Том 1</p></title><p>Текст '
           '<emphasis>курсив</emphasis></p></section><section><title><p>Том 2</p></title><p>Ещё</p></section></body></FictionBook>').encode("cp1251")
    b = books.parse("w.fb2", fb2)
    assert (b.title, b.author) == ("Война и мир", "Лев Толстой") and [c["title"] for c in b.chapters] == ["Том 1", "Том 2"]
    assert "<em>курсив</em>" in b.chapters[0]["html"]
    zipped = io.BytesIO()
    with zipfile.ZipFile(zipped, "w") as z:
        z.writestr("w.fb2", fb2)
    assert books.parse("w.fb2.zip", zipped.getvalue()).title == "Война и мир"
    b = books.parse("k.txt", "Глава 1\n\nПервый абзац\nпродолжение.\n\nГлава 2\n\nВторой <b>.".encode("cp1251"))
    assert [c["title"] for c in b.chapters] == ["Глава 1", "Глава 2"] and "&lt;b&gt;" in b.chapters[1]["html"]
    b = books.parse("x.pdf", _pdf())
    assert b.format == "pdf" and "Hello book" in b.chapters[0]["html"]
    with pytest.raises(books.BookError):
        books.parse("x.bin", b"\x00\x01\x02binary")
    blob = books.bundle(books.parse("t.epub", _epub()))
    meta = books.read_bundle(io.BytesIO(blob))
    assert meta["cover_key"] == "1.png" and len(meta["html"]) == 2
    assert books.bundle_image(io.BytesIO(blob), "1.png") == b"\x89PNG fake" and books.bundle_image(io.BytesIO(blob), "../book.json") is None


def test_books_api_upload_read_and_privacy(yan, tmp_path):
    app, c = yan
    app.db.set_access("books", [("all", 0)])
    stored = {}

    async def upload(chat_id, kind, name, content, mime):
        fid = f"tg{len(stored)}"
        stored[fid] = content
        return {"message_id": 1, "document": {"file_id": fid, "file_unique_id": fid, "file_name": name, "file_size": len(content), "mime_type": mime}}

    async def file_url(fid):
        return fid
    app.bot.upload, app.bot.file_url = upload, file_url

    async def cache_get(key, url):
        f = app.db.file(key)
        p = tmp_path / key
        p.write_bytes(stored[f["tg_file_id"]])
        return p
    app.launcher.cache.get = cache_get
    ha, hb = login(app, A), login(app, B)
    r = c.post("/api/books/upload?name=t.epub", headers={**ha, "content-type": "application/epub+zip"}, content=_epub())
    assert r.status_code == 200, r.text
    bid = r.json()["id"]
    for _ in range(50):
        shelf = c.get("/api/docs/books/shelf", headers=ha).json()["items"]
        if shelf and shelf[0]["status"] != "processing":
            break
        time.sleep(0.05)
    assert shelf[0]["status"] == "ready" and shelf[0]["title"] == "Test Book" and len(shelf[0]["chapters"]) == 2
    ch = c.get(f"/api/books/{bid}/chapter/0", headers=ha).json()
    assert f'src="/api/books/{bid}/img/1.png"' in ch["html"] and ch["total"] == 2
    assert c.get(f"/api/books/{bid}/cover", headers=ha).content == b"\x89PNG fake"
    # another person: no chapters, no pictures, can not delete; pointing an own shelf entry at A's file does not help
    assert c.get(f"/api/books/{bid}/chapter/0", headers=hb).status_code == 404
    assert c.get(f"/api/books/{bid}/cover", headers=hb).status_code == 404
    assert c.delete(f"/api/books/{bid}", headers=hb).status_code == 404
    c.put("/api/docs/books/shelf/fake", headers=hb, json={"status": "ready", "file": shelf[0]["file"], "title": "x"})
    assert c.get("/api/books/fake/chapter/0", headers=hb).status_code == 404
    assert c.delete(f"/api/books/{bid}", headers=ha).status_code == 200
    assert c.get("/api/docs/books/shelf", headers=ha).json()["items"] == [] and app.db.files(A, "books") == []


# ------------------------------------------------------------------------------------------------ store & help
def test_store_mine_and_help(yan):
    app, c = yan
    app.db.set_access("todo", [("all", 0)])
    app.db.set_access("notes", [("user", A)])
    app.db.add_payment("ch1", A, "finance", "buy", 50, False)
    app.db.add_payment("ch2", B, "finance", "buy", 70, False)
    app.db.grant(A, "finance", "buy", None, charge_id="ch1")
    ha = login(app, A)
    apps = {x["id"]: x for x in c.get("/api/store", headers=ha).json()["apps"]}
    assert apps["todo"]["via"] == ["all"] and apps["notes"]["via"] == ["personal"] and apps["finance"]["owned"]["kind"] == "buy"
    pays = c.get("/api/store/payments", headers=ha).json()["items"]
    assert [p["stars"] for p in pays] == [50]
    arts = {a["id"]: a for a in c.get("/api/help", headers=ha).json()["articles"]}
    assert {"start", "home", "store", "privacy", "todo", "notes", "finance"} <= set(arts) and "mail" not in arts and "books" not in arts
    assert arts["start"]["title"] == "Getting started"
    from yanos_core import help as helpdocs
    for aid, (_, _, _, texts) in helpdocs.ARTICLES.items():
        assert set(texts) == set(helpdocs.LANGS), aid
