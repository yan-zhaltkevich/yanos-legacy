"""Mail: the user's own mailboxes over IMAP (reading) and SMTP (sending), like any mail app.

Passwords (usually app passwords) are encrypted per user exactly like AI keys (crypto.py) and are never sent back.
Only public mail servers can be reached: the host must resolve to public addresses, ports are limited to the mail
ones and TLS is required (SSL or STARTTLS) — so a mailbox can not be used to probe the Pi or the home network.
The functions here are blocking (imaplib / smtplib); the launcher runs them in threads.
"""
from __future__ import annotations

import base64
import email
import email.utils
import imaplib
import ipaddress
import re
import smtplib
import socket
import ssl
import threading
import time
from email import policy
from email.message import EmailMessage

TIMEOUT = 25
PAGE = 40
MAX_FETCH = 25 * 1024 * 1024
IMAP_PORTS = {993: "ssl", 143: "starttls"}
SMTP_PORTS = {465: "ssl", 587: "starttls", 2525: "starttls"}

# domain -> (imap host, smtp host, smtp port). IMAP is 993 / SSL everywhere here.
PRESETS = {
    "gmail.com": ("imap.gmail.com", "smtp.gmail.com", 465), "googlemail.com": ("imap.gmail.com", "smtp.gmail.com", 465),
    "outlook.com": ("outlook.office365.com", "smtp-mail.outlook.com", 587), "hotmail.com": ("outlook.office365.com", "smtp-mail.outlook.com", 587),
    "live.com": ("outlook.office365.com", "smtp-mail.outlook.com", 587),
    "icloud.com": ("imap.mail.me.com", "smtp.mail.me.com", 587), "me.com": ("imap.mail.me.com", "smtp.mail.me.com", 587),
    "yahoo.com": ("imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465),
    "yandex.ru": ("imap.yandex.com", "smtp.yandex.com", 465), "ya.ru": ("imap.yandex.com", "smtp.yandex.com", 465),
    "yandex.com": ("imap.yandex.com", "smtp.yandex.com", 465), "yandex.by": ("imap.yandex.com", "smtp.yandex.com", 465),
    "mail.ru": ("imap.mail.ru", "smtp.mail.ru", 465), "bk.ru": ("imap.mail.ru", "smtp.mail.ru", 465),
    "inbox.ru": ("imap.mail.ru", "smtp.mail.ru", 465), "list.ru": ("imap.mail.ru", "smtp.mail.ru", 465),
    "wp.pl": ("imap.wp.pl", "smtp.wp.pl", 465), "o2.pl": ("poczta.o2.pl", "poczta.o2.pl", 465),
    "onet.pl": ("imap.poczta.onet.pl", "smtp.poczta.onet.pl", 465), "op.pl": ("imap.poczta.onet.pl", "smtp.poczta.onet.pl", 465),
    "interia.pl": ("poczta.interia.pl", "poczta.interia.pl", 465), "gmx.com": ("imap.gmx.com", "mail.gmx.com", 587),
    "gmx.net": ("imap.gmx.net", "mail.gmx.net", 587), "gmx.de": ("imap.gmx.net", "mail.gmx.net", 587),
    "ukr.net": ("imap.ukr.net", "smtp.ukr.net", 465), "zoho.com": ("imap.zoho.com", "smtp.zoho.com", 465),
    "zoho.eu": ("imap.zoho.eu", "smtp.zoho.eu", 465), "fastmail.com": ("imap.fastmail.com", "smtp.fastmail.com", 465),
    "aol.com": ("imap.aol.com", "smtp.aol.com", 465), "seznam.cz": ("imap.seznam.cz", "smtp.seznam.cz", 465),
}
HELP = {"gmail.com": "https://myaccount.google.com/apppasswords", "googlemail.com": "https://myaccount.google.com/apppasswords",
        "icloud.com": "https://account.apple.com", "me.com": "https://account.apple.com", "yahoo.com": "https://login.yahoo.com/myaccount/security",
        "yandex.ru": "https://id.yandex.ru/security/app-passwords", "ya.ru": "https://id.yandex.ru/security/app-passwords",
        "yandex.com": "https://id.yandex.com/security/app-passwords", "mail.ru": "https://account.mail.ru/user/2-step-auth/passwords"}
ROLES = {"\\sent": "sent", "\\trash": "trash", "\\drafts": "drafts", "\\junk": "junk", "\\archive": "archive", "\\all": "all", "\\flagged": "flagged"}
NAME_ROLES = {"sent": "sent", "sent items": "sent", "sent mail": "sent", "wysłane": "sent", "отправленные": "sent", "надіслані": "sent",
              "trash": "trash", "deleted": "trash", "deleted items": "trash", "kosz": "trash", "корзина": "trash", "удаленные": "trash",
              "кошик": "trash", "drafts": "drafts", "kopie robocze": "drafts", "черновики": "drafts", "чернетки": "drafts",
              "spam": "junk", "junk": "junk", "junk e-mail": "junk", "спам": "junk", "archive": "archive", "archiwum": "archive", "архив": "archive"}


class MailError(Exception):
    pass


def guess(address: str) -> dict:
    """Server settings for an address: a known provider, or the usual imap./smtp. names of its domain."""
    domain = address.rsplit("@", 1)[-1].lower().strip()
    imap_host, smtp_host, smtp_port = PRESETS.get(domain, (f"imap.{domain}", f"smtp.{domain}", 465))
    return {"imap_host": imap_host, "imap_port": 993, "smtp_host": smtp_host, "smtp_port": smtp_port,
            "known": domain in PRESETS, "help": HELP.get(domain, "")}


def public_ip(host: str, port: int, allowed: dict) -> str:
    """The first public address of a mail server; refuses private / local addresses and non-mail ports."""
    if port not in allowed:
        raise MailError("bad_port")
    if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host or "") or "." not in host:
        raise MailError("bad_host")
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        raise MailError("dns") from None
    ips = [i[4][0] for i in infos]
    if not ips or any(not ipaddress.ip_address(ip.split("%")[0]).is_global for ip in ips):
        raise MailError("bad_host")
    return ips[0]


def _ctx() -> ssl.SSLContext:
    return ssl.create_default_context()


class _IMAPS(imaplib.IMAP4_SSL):
    """IMAP over SSL to an address checked by public_ip(); the certificate is checked against the host name."""

    def __init__(self, host: str, port: int, ip: str):
        self._ip = ip
        super().__init__(host, port, ssl_context=_ctx(), timeout=TIMEOUT)

    def _create_socket(self, timeout):
        return self.ssl_context.wrap_socket(socket.create_connection((self._ip, self.port), timeout), server_hostname=self.host)


class _IMAP(imaplib.IMAP4):
    def __init__(self, host: str, port: int, ip: str):
        self._ip = ip
        super().__init__(host, port, timeout=TIMEOUT)

    def _create_socket(self, timeout):
        return socket.create_connection((self._ip, self.port), timeout)


class _SMTPS(smtplib.SMTP_SSL):
    def __init__(self, ip: str, **kw):
        self._ip = ip
        super().__init__(context=_ctx(), timeout=TIMEOUT, **kw)

    def _get_socket(self, host, port, timeout):
        return self.context.wrap_socket(socket.create_connection((self._ip, port), timeout), server_hostname=self._host)


class _SMTP(smtplib.SMTP):
    def __init__(self, ip: str, **kw):
        self._ip = ip
        super().__init__(timeout=TIMEOUT, **kw)

    def _get_socket(self, host, port, timeout):
        return socket.create_connection((self._ip, port), timeout)


def _login_error(e: Exception) -> MailError:
    text = str(e)
    if re.search(r"auth|login|credential|password|invalid|denied|AUTHENTICATIONFAILED|535|534", text, re.I):
        return MailError("auth")
    return MailError("connect")


def imap_connect(acc: dict, password: str) -> imaplib.IMAP4:
    host, port = acc["imap_host"], int(acc.get("imap_port") or 993)
    ip = public_ip(host, port, IMAP_PORTS)
    try:
        if IMAP_PORTS[port] == "ssl":
            m = _IMAPS(host, port, ip)
        else:
            m = _IMAP(host, port, ip)
            m.starttls(ssl_context=_ctx())                 # required: no plain-text passwords
        m.login(acc.get("login") or acc["email"], password)
    except MailError:
        raise
    except (imaplib.IMAP4.error, ssl.SSLError, OSError) as e:
        raise _login_error(e) from None
    return m


class Pool:
    """One logged-in IMAP connection per mailbox, reused for a couple of minutes (opening one takes a second or two)."""
    IDLE = 120

    def __init__(self):
        self._conns: dict[str, tuple[imaplib.IMAP4, float]] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def run(self, key: str, acc: dict, password: str, fn):
        with self._guard:
            lock = self._locks.setdefault(key, threading.Lock())
        with lock:
            m, used = self._conns.pop(key, (None, 0.0))
            if m is not None and time.time() - used > self.IDLE:
                _close(m)
                m = None
            if m is not None:
                try:
                    m.noop()
                except Exception:  # noqa: BLE001
                    _close(m)
                    m = None
            if m is None:
                m = imap_connect(acc, password)
            try:
                out = fn(m)
            except (imaplib.IMAP4.abort, OSError, ssl.SSLError):
                _close(m)
                raise MailError("connect") from None
            except imaplib.IMAP4.error as e:
                self._conns[key] = (m, time.time())
                raise MailError(str(e)[:200]) from None
            self._conns[key] = (m, time.time())
            return out

    def drop(self, key: str) -> None:
        m, _ = self._conns.pop(key, (None, 0))
        if m is not None:
            _close(m)

    def prune(self) -> None:
        for key, (m, used) in list(self._conns.items()):
            if time.time() - used > self.IDLE:
                self.drop(key)


def _close(m) -> None:
    try:
        m.logout()
    except Exception:  # noqa: BLE001
        pass


# ------------------------------------------------------------------------------------------------- folder names
def decode_utf7(s: str) -> str:
    """IMAP "modified UTF-7" folder names (RFC 3501): &BB4EQgQ,BEAEMAQyBDsENQQ9BD0ESwQ1- -> Отправленные."""
    out, i = [], 0
    while i < len(s):
        if s[i] == "&":
            j = s.find("-", i)
            if j == -1:
                out.append(s[i:])
                break
            chunk = s[i + 1:j]
            if not chunk:
                out.append("&")
            else:
                b = chunk.replace(",", "/")
                b += "=" * (-len(b) % 4)
                try:
                    out.append(base64.b64decode(b).decode("utf-16-be"))
                except (ValueError, UnicodeDecodeError):
                    out.append(s[i:j + 1])
            i = j + 1
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


def _quote(name: str) -> str:
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


LIST_RE = re.compile(r'\((?P<flags>[^)]*)\) (?P<delim>"[^"]*"|NIL) (?P<name>.+)$')


def folders(m) -> list[dict]:
    typ, data = m.list()
    out = []
    for raw in data or []:
        if isinstance(raw, tuple):                     # a literal name
            line, name = raw[0].decode("utf-8", "replace"), raw[1].decode("utf-8", "replace")
            mt = LIST_RE.match(line + " x")
        else:
            line = raw.decode("utf-8", "replace") if raw else ""
            mt = LIST_RE.match(line)
            name = mt.group("name") if mt else ""
        if not mt:
            continue
        flags = mt.group("flags").lower().split()
        if "\\noselect" in flags or "\\nonexistent" in flags:
            continue
        name = name.strip()
        if name.startswith('"') and name.endswith('"'):
            name = name[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        title = decode_utf7(name)
        delim = mt.group("delim").strip('"')
        leaf = title.rsplit(delim, 1)[-1] if delim and delim != "NIL" else title
        role = "inbox" if name.upper() == "INBOX" else next((ROLES[f] for f in flags if f in ROLES), "") or NAME_ROLES.get(leaf.lower(), "")
        out.append({"name": name, "title": "INBOX" if role == "inbox" else leaf, "path": title, "role": role})
    order = {"inbox": 0, "drafts": 2, "sent": 3, "archive": 4, "junk": 5, "trash": 6}
    return sorted(out, key=lambda f: (order.get(f["role"], 1 if not f["role"] else 7), f["path"].lower()))


# ------------------------------------------------------------------------------------------------- headers
def _hdr(msg, name: str) -> str:
    try:
        return str(msg.get(name, "") or "").strip()
    except Exception:  # noqa: BLE001 — broken encodings in old mail
        return ""


def _addr(value: str) -> list[dict]:
    return [{"name": n, "email": a} for n, a in email.utils.getaddresses([value]) if a or n][:100]


def _date(value: str) -> int:
    try:
        return int(email.utils.parsedate_to_datetime(value).timestamp())
    except (TypeError, ValueError, IndexError):
        return 0


def _fetch_pairs(data) -> list[tuple[bytes, bytes]]:
    return [(d[0], d[1]) for d in data or [] if isinstance(d, tuple)]


META_RE = re.compile(rb"UID (\d+)|FLAGS \(([^)]*)\)|RFC822\.SIZE (\d+)")


def _meta(head: bytes) -> dict:
    out = {"uid": 0, "flags": [], "size": 0}
    for m in META_RE.finditer(head):
        if m.group(1):
            out["uid"] = int(m.group(1))
        elif m.group(2) is not None:
            out["flags"] = m.group(2).decode().split()
        elif m.group(3):
            out["size"] = int(m.group(3))
    return out


def select(m, folder: str, readonly: bool = True) -> int:
    typ, data = m.select(_quote(folder), readonly=readonly)
    if typ != "OK":
        raise MailError("no_folder")
    try:
        return int(data[0])
    except (TypeError, ValueError, IndexError):
        return 0


def search(m, query: str = "", unread: bool = False) -> list[int]:
    crit = ["UNSEEN"] if unread else []
    if query:
        m.literal = query.encode("utf-8")
        typ, data = m.uid("SEARCH", "CHARSET", "UTF-8", *crit, "TEXT")
    else:
        typ, data = m.uid("SEARCH", *(crit or ["ALL"]))
    if typ != "OK":
        return []
    return sorted({int(x) for x in (data[0] or b"").split()}, reverse=True)


HEAD_ITEMS = "(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE)])"


def headers(m, uids: list[int]) -> list[dict]:
    if not uids:
        return []
    typ, data = m.uid("FETCH", ",".join(map(str, uids)), HEAD_ITEMS)
    return _parse_heads(data)


def headers_seq(m, lo: int, hi: int) -> list[dict]:
    """Headers of messages lo..hi by position (the newest are at the end) — no need to list every uid of a big folder."""
    if hi < 1 or lo > hi:
        return []
    typ, data = m.fetch(f"{max(1, lo)}:{hi}", HEAD_ITEMS)
    return _parse_heads(data) if typ == "OK" else []


def _parse_heads(data) -> list[dict]:
    out = []
    for head, body in _fetch_pairs(data):
        meta = _meta(head)
        msg = email.message_from_bytes(body, policy=policy.default)
        sender = _addr(_hdr(msg, "from"))
        ctype = _hdr(msg, "content-type").lower()
        out.append({"uid": meta["uid"], "seen": "\\Seen" in meta["flags"], "flagged": "\\Flagged" in meta["flags"],
                    "answered": "\\Answered" in meta["flags"], "size": meta["size"],
                    "from": (sender[0]["name"] or sender[0]["email"]) if sender else "", "from_email": sender[0]["email"] if sender else "",
                    "to": [a["name"] or a["email"] for a in _addr(_hdr(msg, "to"))][:5],
                    "subject": _hdr(msg, "subject")[:300], "date": _date(_hdr(msg, "date")),
                    "attach": "multipart/mixed" in ctype})
    return sorted(out, key=lambda x: -x["uid"])


def list_messages(m, folder: str, page: int = 0, query: str = "", unread: bool = False) -> dict:
    n = select(m, folder)
    if not query and not unread:                    # the usual case: the newest letters by position, one command
        hi = n - page * PAGE
        lo = max(1, hi - PAGE + 1)
        return {"total": n, "page": page, "more": hi - PAGE >= 1, "items": headers_seq(m, lo, hi) if hi >= 1 else []}
    uids = search(m, query, unread)
    part = uids[page * PAGE:(page + 1) * PAGE]
    return {"total": len(uids), "page": page, "more": len(uids) > (page + 1) * PAGE, "items": headers(m, part)}


# ------------------------------------------------------------------------------------------------- one message
def _raw(m, folder: str, uid: int, mark_seen: bool) -> tuple[bytes, list[str]]:
    select(m, folder, readonly=not mark_seen)
    typ, data = m.uid("FETCH", str(uid), "(UID FLAGS RFC822.SIZE)")
    pairs = data[0] if data and data[0] else b""
    meta = _meta(pairs if isinstance(pairs, bytes) else pairs[0])
    if not meta["uid"]:
        raise MailError("not_found")
    part = "BODY.PEEK[HEADER]" if meta["size"] > MAX_FETCH else "BODY.PEEK[]"
    typ, data = m.uid("FETCH", str(uid), f"({part})")
    got = _fetch_pairs(data)
    if not got:
        raise MailError("not_found")
    if mark_seen and "\\Seen" not in meta["flags"]:
        m.uid("STORE", str(uid), "+FLAGS.SILENT", "(\\Seen)")
    return got[0][1], meta["flags"] + (["_truncated"] if meta["size"] > MAX_FETCH else [])


def _attachments(msg) -> list:
    return [p for p in msg.walk() if not p.is_multipart() and (p.get_content_disposition() == "attachment" or
            (p.get_filename() and p.get_content_maintype() != "text" and not p.get("content-id")))]


def read_message(m, folder: str, uid: int, mark_seen: bool = True) -> dict:
    raw, flags = _raw(m, folder, uid, mark_seen)
    msg = email.message_from_bytes(raw, policy=policy.default)
    html_part = msg.get_body(preferencelist=("html",))
    text_part = msg.get_body(preferencelist=("plain",))

    def content(p) -> str:
        try:
            return p.get_content() if p is not None else ""
        except (LookupError, ValueError, AssertionError):
            payload = p.get_payload(decode=True) or b""
            return payload.decode("utf-8", "replace")
    html_body = content(html_part)
    if html_body:                                   # inline pictures (cid:) become data: URLs; the rest stays remote
        for p in msg.walk():
            cid = (p.get("content-id") or "").strip("<> ")
            if cid and p.get_content_maintype() == "image" and f"cid:{cid}" in html_body:
                data = p.get_payload(decode=True) or b""
                if len(data) < 2 * 1024 * 1024:
                    html_body = html_body.replace(f"cid:{cid}", f"data:{p.get_content_type()};base64,{base64.b64encode(data).decode()}")
    atts = [{"i": i, "name": p.get_filename() or f"file-{i + 1}", "mime": p.get_content_type(),
             "size": len(p.get_payload(decode=True) or b"")} for i, p in enumerate(_attachments(msg))]
    return {"uid": uid, "folder": folder, "subject": _hdr(msg, "subject"), "date": _date(_hdr(msg, "date")),
            "from": _addr(_hdr(msg, "from")), "to": _addr(_hdr(msg, "to")), "cc": _addr(_hdr(msg, "cc")),
            "reply_to": _addr(_hdr(msg, "reply-to")), "message_id": _hdr(msg, "message-id"), "references": _hdr(msg, "references"),
            "html": html_body[:2_000_000], "text": content(text_part)[:500_000], "attachments": atts,
            "seen": True, "flagged": "\\Flagged" in flags, "truncated": "_truncated" in flags}


def attachment(m, folder: str, uid: int, index: int) -> tuple[str, str, bytes]:
    raw, _ = _raw(m, folder, uid, False)
    parts = _attachments(email.message_from_bytes(raw, policy=policy.default))
    if not 0 <= index < len(parts):
        raise MailError("not_found")
    p = parts[index]
    return p.get_filename() or f"file-{index + 1}", p.get_content_type(), p.get_payload(decode=True) or b""


def set_flag(m, folder: str, uids: list[int], flag: str, on: bool) -> None:
    select(m, folder, readonly=False)
    m.uid("STORE", ",".join(map(str, uids)), "+FLAGS.SILENT" if on else "-FLAGS.SILENT", f"({flag})")


def move(m, folder: str, uids: list[int], dest: str) -> None:
    select(m, folder, readonly=False)
    ids = ",".join(map(str, uids))
    caps = {c.decode().upper() if isinstance(c, bytes) else str(c).upper() for c in m.capabilities}
    if "MOVE" in caps:
        typ, _ = m.uid("MOVE", ids, _quote(dest))
        if typ == "OK":
            return
    typ, _ = m.uid("COPY", ids, _quote(dest))
    if typ != "OK":
        raise MailError("move_failed")
    m.uid("STORE", ids, "+FLAGS.SILENT", "(\\Deleted)")
    if "UIDPLUS" in caps:
        m.uid("EXPUNGE", ids)
    else:
        m.expunge()


def delete(m, folder: str, uids: list[int]) -> str:
    """To the Trash folder; in the Trash itself (or without one) — for good."""
    trash = next((f["name"] for f in folders(m) if f["role"] == "trash"), None)
    if trash and trash != folder:
        move(m, folder, uids, trash)
        return "trash"
    select(m, folder, readonly=False)
    m.uid("STORE", ",".join(map(str, uids)), "+FLAGS.SILENT", "(\\Deleted)")
    m.expunge()
    return "deleted"


def append_sent(m, raw: bytes) -> None:
    sent = next((f["name"] for f in folders(m) if f["role"] == "sent"), None)
    if sent:
        m.append(_quote(sent), "(\\Seen)", imaplib.Time2Internaldate(time.time()), raw)


def poll(m, last_uid: int) -> dict:
    """Unread count, the newest letters of the Inbox and the ones that arrived after last_uid (for notifications —
    every new letter, also one already read in another app between two checks)."""
    n = select(m, "INBOX")
    unseen = search(m, unread=True)
    recent = headers_seq(m, n - 4, n)                # the five newest by position
    newest = max((x["uid"] for x in recent), default=last_uid)
    new = []
    if last_uid and newest > last_uid:              # only the uids after the last check, not every uid of the box
        typ, data = m.uid("SEARCH", f"UID {last_uid + 1}:*")
        fresh = sorted((int(x) for x in (data[0] or b"").split() if int(x) > last_uid), reverse=True) if typ == "OK" else []
        new = headers(m, fresh[:5])
    return {"unread": len(unseen), "recent": recent, "new": new, "max_uid": max(newest, last_uid)}


# ------------------------------------------------------------------------------------------------- sending
ADDR_RE = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")


def addresses(value: str) -> list[str]:
    out = []
    for name, addr in email.utils.getaddresses([value or ""]):
        if addr:
            if not ADDR_RE.match(addr):
                raise MailError("bad_address")
            out.append(email.utils.formataddr((name, addr)) if name else addr)
    return out


def build(acc: dict, to: str, subject: str, text: str, cc: str = "", bcc: str = "", reply: dict | None = None,
          files: list[tuple[str, str, bytes]] = ()) -> tuple[EmailMessage, list[str]]:
    msg = EmailMessage()
    rcpt_to, rcpt_cc, rcpt_bcc = addresses(to), addresses(cc), addresses(bcc)
    if not rcpt_to and not rcpt_cc and not rcpt_bcc:
        raise MailError("no_recipient")
    if len(rcpt_to) + len(rcpt_cc) + len(rcpt_bcc) > 50:
        raise MailError("too_many")
    msg["From"] = email.utils.formataddr((acc.get("name") or "", acc["email"]))
    if rcpt_to:
        msg["To"] = ", ".join(rcpt_to)
    if rcpt_cc:
        msg["Cc"] = ", ".join(rcpt_cc)
    msg["Subject"] = subject[:300]
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain=acc["email"].rsplit("@", 1)[-1])
    if reply and reply.get("message_id"):
        msg["In-Reply-To"] = reply["message_id"]
        msg["References"] = (reply.get("references", "") + " " + reply["message_id"]).strip()[-2000:]
    msg.set_content(text)
    for name, mime, data in files:
        main, _, sub = (mime or "application/octet-stream").partition("/")
        msg.add_attachment(data, maintype=main or "application", subtype=sub or "octet-stream", filename=name)
    envelope = [email.utils.parseaddr(a)[1] for a in rcpt_to + rcpt_cc + rcpt_bcc]
    return msg, envelope


def _smtp(acc: dict, password: str, then=None) -> None:
    """Log in to the SMTP server (SSL or STARTTLS) and optionally do something with the session."""
    host, port = acc["smtp_host"], int(acc.get("smtp_port") or 465)
    ip = public_ip(host, port, SMTP_PORTS)
    try:
        s = _SMTPS(ip, host=host, port=port) if SMTP_PORTS[port] == "ssl" else _SMTP(ip, host=host, port=port)
        with s:
            if SMTP_PORTS[port] == "starttls":
                s.starttls(context=_ctx())
            try:
                s.login(acc.get("login") or acc["email"], password)
            except (smtplib.SMTPAuthenticationError, smtplib.SMTPServerDisconnected):
                raise MailError("auth") from None        # Gmail simply hangs up on a wrong password
            if then:
                then(s)
    except MailError:
        raise
    except smtplib.SMTPRecipientsRefused:
        raise MailError("bad_address") from None
    except (smtplib.SMTPException, ssl.SSLError, OSError) as e:
        raise _login_error(e) from None


def send(acc: dict, password: str, msg: EmailMessage, envelope: list[str]) -> bytes:
    _smtp(acc, password, lambda s: s.send_message(msg, from_addr=acc["email"], to_addrs=envelope))
    return msg.as_bytes(policy=policy.SMTP)


def check_smtp(acc: dict, password: str) -> None:
    _smtp(acc, password)
