"""Mail app API: mailboxes of the signed-in user only (every query is filtered by the owner), plus a background
check of the Inbox for the home widget and Telegram notifications about new letters. IMAP / SMTP itself: mail.py.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import secrets
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import crypto, i18n, mail
from .fmt import esc

log = logging.getLogger("yanos.mail")
MAX_ACCOUNTS = 5
SEND_PER_HOUR = 40
CHECK_EVERY = 120
FOLDER_RE = re.compile(r"^[^\r\n\x00]{1,300}$")


async def _json(request: Request) -> dict:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


def _err(e: Exception) -> JSONResponse:
    code = str(e) or "error"
    return JSONResponse({"error": code}, status_code=502 if code in ("connect", "dns") else 400)


class MailBox:
    def __init__(self, cfg, db, bot, cache, can_use):
        self.cfg, self.db, self.bot, self.cache, self.can_use = cfg, db, bot, cache, can_use
        self.pool = mail.Pool()
        self._sent: dict[int, list[float]] = {}
        self._folder_cache: dict[str, tuple[float, list]] = {}

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/mail/accounts", self.accounts), Route("/api/mail/accounts", self.add_account, methods=["POST"]),
            Route("/api/mail/accounts/{acc}", self.update_account, methods=["PUT"]),
            Route("/api/mail/accounts/{acc}", self.delete_account, methods=["DELETE"]),
            Route("/api/mail/guess", self.guess, methods=["POST"]),
            Route("/api/mail/summary", self.summary),
            Route("/api/mail/{acc}/folders", self.folders),
            Route("/api/mail/{acc}/messages", self.messages),
            Route("/api/mail/{acc}/message", self.message),
            Route("/api/mail/{acc}/attachment", self.attachment),
            Route("/api/mail/{acc}/attachment/save", self.save_attachment, methods=["POST"]),
            Route("/api/mail/{acc}/flags", self.flags, methods=["POST"]),
            Route("/api/mail/{acc}/move", self.move, methods=["POST"]),
            Route("/api/mail/{acc}/delete", self.delete, methods=["POST"]),
            Route("/api/mail/{acc}/send", self.send, methods=["POST"]),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    # --- helpers -------------------------------------------------------------------------------
    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _ok(self, request: Request) -> bool:
        return self.can_use(request, "mail")

    def _account(self, request: Request) -> tuple[dict, str] | None:
        """The mailbox from the URL — only if it belongs to the signed-in user — and its password."""
        if not self._ok(request):
            return None
        uid = self._uid(request)
        got = self.db.mail_account(request.path_params["acc"], uid)
        if not got:
            return None
        acc, blob = got
        return acc, crypto.decrypt(self.cfg.master_key, uid, blob)

    async def _imap(self, acc: dict, password: str, fn):
        return await asyncio.to_thread(self.pool.run, acc["id"], acc, password, fn)

    @staticmethod
    def _view(a: dict) -> dict:
        return {k: a.get(k) for k in ("id", "email", "name", "signature", "notify", "imap_host", "imap_port", "smtp_host",
                                      "smtp_port", "login", "error", "unread", "checked_at")}

    @staticmethod
    def _folder(v) -> str:
        v = str(v or "INBOX")
        if not FOLDER_RE.match(v):
            raise mail.MailError("no_folder")
        return v

    @staticmethod
    def _uids(v) -> list[int]:
        out = [int(x) for x in (v or []) if str(x).isdigit()][:200]
        if not out:
            raise mail.MailError("no_messages")
        return out

    # --- accounts ------------------------------------------------------------------------------
    async def accounts(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        return JSONResponse({"accounts": [self._view(a) for a in self.db.mail_accounts(self._uid(request))]})

    async def guess(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        address = str((await _json(request)).get("email", ""))[:200]
        if not mail.ADDR_RE.match(address):
            return JSONResponse({"error": "bad_address"}, status_code=400)
        return JSONResponse(mail.guess(address))

    def _settings(self, b: dict, base: dict) -> dict:
        address = str(b.get("email") or base.get("email") or "").strip()[:200]
        if not mail.ADDR_RE.match(address):
            raise mail.MailError("bad_address")
        g = mail.guess(address)

        def port(k, allowed):
            p = int(b.get(k) or base.get(k) or g[k])
            if p not in allowed:
                raise mail.MailError("bad_port")
            return p
        return {"email": address, "name": str(b.get("name", base.get("name", "")))[:100],
                "login": str(b.get("login", base.get("login", "")) or "")[:200].strip(),
                "imap_host": str(b.get("imap_host") or base.get("imap_host") or g["imap_host"]).strip().lower()[:253],
                "imap_port": port("imap_port", mail.IMAP_PORTS),
                "smtp_host": str(b.get("smtp_host") or base.get("smtp_host") or g["smtp_host"]).strip().lower()[:253],
                "smtp_port": port("smtp_port", mail.SMTP_PORTS)}

    async def add_account(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        uid, b = self._uid(request), await _json(request)
        if len(self.db.mail_accounts(uid)) >= MAX_ACCOUNTS:
            return JSONResponse({"error": "too_many_accounts"}, status_code=400)
        password = str(b.get("password") or "")[:500]
        try:
            acc = self._settings(b, {})
            if not password:
                raise mail.MailError("auth")
            acc_id = secrets.token_urlsafe(9)
            acc.update({"id": acc_id, "notify": True, "signature": "", "last_uid": 0})
            # both directions must work before the mailbox is saved
            await asyncio.to_thread(self.pool.run, acc_id, acc, password, lambda m: mail.poll(m, 0))
            await asyncio.to_thread(mail.check_smtp, acc, password)
        except mail.MailError as e:
            return _err(e)
        self.db.put_mail_account(acc_id, uid, acc, crypto.encrypt(self.cfg.master_key, uid, password))
        self.db.audit(uid, "mail_account_add", acc["email"].rsplit("@", 1)[-1])
        asyncio.get_running_loop().create_task(self.check_account({**acc, "owner": uid}))
        return JSONResponse({"ok": True, "id": acc_id})

    async def update_account(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        uid, b = self._uid(request), await _json(request)
        got = self.db.mail_account(request.path_params["acc"], uid)
        if not got:
            return Response(status_code=404)
        acc, blob = got
        password = str(b.get("password") or "")[:500]
        try:
            new = {**acc, **self._settings(b, acc)}
            new["email"] = acc["email"]                       # the address itself does not change; add another mailbox
            for k in ("signature",):
                if k in b:
                    new[k] = str(b[k] or "")[:2000]
            if "notify" in b:
                new["notify"] = bool(b["notify"])
            changed = password or any(new[k] != acc.get(k) for k in ("imap_host", "imap_port", "smtp_host", "smtp_port", "login"))
            if changed:
                pw = password or crypto.decrypt(self.cfg.master_key, uid, blob)
                self.pool.drop(acc["id"])
                await asyncio.to_thread(self.pool.run, acc["id"], new, pw, lambda m: mail.poll(m, 0))
                await asyncio.to_thread(mail.check_smtp, new, pw)
                new["error"] = ""
        except mail.MailError as e:
            return _err(e)
        self.db.put_mail_account(acc["id"], uid, new, crypto.encrypt(self.cfg.master_key, uid, password) if password else None)
        return JSONResponse({"ok": True})

    async def delete_account(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        uid = self._uid(request)
        self.pool.drop(request.path_params["acc"])
        self.db.delete_mail_account(request.path_params["acc"], uid)
        self.db.audit(uid, "mail_account_delete", "")
        return JSONResponse({"ok": True})

    async def summary(self, request: Request) -> Response:
        """For the home widget: from the last background check, no mail server is asked here."""
        if not self._ok(request):
            return Response(status_code=404)
        accs = self.db.mail_accounts(self._uid(request))
        recent = sorted(((a["id"], m) for a in accs for m in a.get("recent") or []), key=lambda x: -x[1].get("date", 0))
        return JSONResponse({"accounts": [{"id": a["id"], "email": a["email"], "unread": a.get("unread", 0), "error": a.get("error", "")} for a in accs],
                             "unread": sum(a.get("unread", 0) for a in accs),
                             "recent": [{"acc": acc, **{k: m.get(k) for k in ("uid", "from", "subject", "seen", "date")}} for acc, m in recent[:5]]})

    # --- reading -------------------------------------------------------------------------------
    async def folders(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        acc_id = got[0]["id"]
        cached = self._folder_cache.get(acc_id)
        if cached and time.time() - cached[0] < 600 and request.query_params.get("fresh") != "1":    # folders rarely change
            return JSONResponse({"folders": cached[1]})
        try:
            got_folders = await self._imap(*got, mail.folders)
        except mail.MailError as e:
            return _err(e)
        self._folder_cache[acc_id] = (time.time(), got_folders)
        return JSONResponse({"folders": got_folders})

    async def messages(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        q = request.query_params
        try:
            folder, page = self._folder(q.get("folder")), max(0, min(int(q.get("page") or 0), 500))
            query = str(q.get("q") or "")[:200].replace("\r", " ").replace("\n", " ")
            data = await self._imap(*got, lambda m: mail.list_messages(m, folder, page, query, q.get("unread") == "1"))
        except (mail.MailError, ValueError) as e:
            return _err(e)
        return JSONResponse(data)

    async def message(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        q = request.query_params
        try:
            folder, uid = self._folder(q.get("folder")), int(q.get("uid") or 0)
            data = await self._imap(*got, lambda m: mail.read_message(m, folder, uid))
        except (mail.MailError, ValueError) as e:
            return _err(e)
        return JSONResponse(data)

    async def attachment(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        q = request.query_params
        try:
            folder, uid, i = self._folder(q.get("folder")), int(q.get("uid") or 0), int(q.get("i") or 0)
            name, mime, data = await self._imap(*got, lambda m: mail.attachment(m, folder, uid, i))
        except (mail.MailError, ValueError) as e:
            return _err(e)
        from urllib.parse import quote
        inline = mime.startswith(("image/", "text/plain", "application/pdf", "audio/", "video/")) and not q.get("download")
        return Response(data, media_type=mime if inline else "application/octet-stream", headers={
            "content-disposition": f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(name, safe='')}",
            "cache-control": "private, max-age=600", "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"})

    async def save_attachment(self, request: Request) -> Response:
        """An attachment into the user's Drive (folder "Mail")."""
        from .files import file_row_from_message
        got = self._account(request)
        if not got or not self.bot.enabled:
            return Response(status_code=404)
        b, uid = await _json(request), self._uid(request)
        try:
            folder, num, i = self._folder(b.get("folder")), int(b.get("uid") or 0), int(b.get("i") or 0)
            name, mime, data = await self._imap(*got, lambda m: mail.attachment(m, folder, num, i))
        except (mail.MailError, ValueError) as e:
            return _err(e)
        if len(data) > 20 * 1024 * 1024:
            return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            msg = await self.bot.upload(uid, "drive", name, data, mime)
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        row = file_row_from_message(msg, uid, "drive", name, mime, "Mail", stored=bool(self.bot.storage_chat))
        if not row:
            return JSONResponse({"error": "telegram"}, status_code=502)
        self.db.add_file(row)
        return JSONResponse({"ok": True, "id": row["id"]})

    # --- changing ------------------------------------------------------------------------------
    async def flags(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        b = await _json(request)
        flag = {"seen": "\\Seen", "flagged": "\\Flagged"}.get(b.get("flag"))
        try:
            if not flag:
                raise mail.MailError("bad_flag")
            folder, uids = self._folder(b.get("folder")), self._uids(b.get("uids"))
            await self._imap(*got, lambda m: mail.set_flag(m, folder, uids, flag, bool(b.get("on"))))
        except mail.MailError as e:
            return _err(e)
        return JSONResponse({"ok": True})

    async def move(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        b = await _json(request)
        try:
            folder, dest, uids = self._folder(b.get("folder")), self._folder(b.get("dest")), self._uids(b.get("uids"))
            await self._imap(*got, lambda m: mail.move(m, folder, uids, dest))
        except mail.MailError as e:
            return _err(e)
        return JSONResponse({"ok": True})

    async def delete(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        b = await _json(request)
        try:
            folder, uids = self._folder(b.get("folder")), self._uids(b.get("uids"))
            where = await self._imap(*got, lambda m: mail.delete(m, folder, uids))
        except mail.MailError as e:
            return _err(e)
        return JSONResponse({"ok": True, "result": where})

    async def send(self, request: Request) -> Response:
        got = self._account(request)
        if not got:
            return Response(status_code=404)
        acc, password = got
        uid, b = self._uid(request), await _json(request)
        hits = [t for t in self._sent.get(uid, []) if time.time() - t < 3600]
        if len(hits) >= SEND_PER_HOUR:
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        files: list[tuple[str, str, bytes]] = []
        total = 0
        try:
            reply = None
            src = b.get("reply") or b.get("forward")
            if isinstance(src, dict) and src.get("uid"):
                folder, num = self._folder(src.get("folder")), int(src["uid"])
                orig = await self._imap(acc, password, lambda m: mail.read_message(m, folder, num, mark_seen=False))
                if b.get("reply"):
                    reply = {"message_id": orig["message_id"], "references": orig["references"]}
                    await self._imap(acc, password, lambda m: mail.set_flag(m, folder, [num], "\\Answered", True))
                else:                                          # forwarding keeps the attachments of the letter
                    for a in orig["attachments"][:20]:
                        name, mime, data = await self._imap(acc, password, lambda m, i=a["i"]: mail.attachment(m, folder, num, i))
                        files.append((name, mime, data))
                        total += len(data)
            for fid in (b.get("files") or [])[:20]:              # attachments from the user's own Drive
                f = self.db.file(str(fid))
                if not f or f["owner"] != uid:
                    raise mail.MailError("no_file")
                path = await self.cache.get(f["id"], lambda f=f: self.bot.file_url(f["tg_file_id"]))
                data = path.read_bytes()
                files.append((f["name"], f["mime"] or "application/octet-stream", data))
                total += len(data)
            if total > 20 * 1024 * 1024:
                raise mail.MailError("too_large")
            text = str(b.get("text") or "")[:200_000]
            msg, envelope = mail.build(acc, str(b.get("to") or "")[:4000], str(b.get("subject") or "")[:300], text,
                                       str(b.get("cc") or "")[:4000], str(b.get("bcc") or "")[:4000], reply, files)
            raw = await asyncio.to_thread(mail.send, acc, password, msg, envelope)
        except mail.MailError as e:
            return _err(e)
        self._sent[uid] = hits + [time.time()]
        if "gmail.com" not in acc["smtp_host"]:            # Gmail files sent mail itself; the others need a copy in "Sent"
            try:
                await self._imap(acc, password, lambda m: mail.append_sent(m, raw))
            except mail.MailError:
                pass
        return JSONResponse({"ok": True})

    # --- background check: unread count, newest letters, notifications ----------------------------
    async def check_account(self, a: dict) -> None:
        owner = a["owner"]
        got = self.db.mail_account(a["id"], owner)
        if not got:
            return
        acc, blob = got
        try:
            password = crypto.decrypt(self.cfg.master_key, owner, blob)
            res = await asyncio.to_thread(self.pool.run, acc["id"], acc, password, lambda m: mail.poll(m, int(acc.get("last_uid") or 0)))
        except mail.MailError as e:
            acc["error"] = str(e)[:40]
            acc["checked_at"] = int(time.time())
            self.db.put_mail_account(acc["id"], owner, acc)
            return
        except Exception:  # noqa: BLE001
            log.exception("mail check failed")
            return
        acc.update({"unread": res["unread"], "last_uid": res["max_uid"], "error": "", "checked_at": int(time.time()),
                    "recent": [{k: m[k] for k in ("uid", "from", "subject", "seen", "date")} for m in res["recent"]]})
        self.db.put_mail_account(acc["id"], owner, acc)
        if res["new"] and acc.get("notify") and self.bot.enabled:
            user = self.db.get_user(owner)
            if user and (user["status"] == "approved" or owner == self.cfg.owner_id):
                lang = i18n.user_lang(user)
                mine = acc["email"].lower()
                for m in [x for x in res["new"] if x.get("from_email", "").lower() != mine][:5]:   # one message per letter: a Reply to it answers it
                    text = i18n.t("bot.mail_letter", lang, email=esc(acc["email"]), name=esc(m["from"][:80]),
                                  subject=esc(m["subject"][:200] or i18n.t("mail.no_subject", lang)))
                    sent = await self.bot.notify_user(owner, text, title=f"{m['from'][:60]} · {acc['email']}", url=f"/#/a/mail/{acc['id']}/INBOX/{m['uid']}",
                                                 reply_markup=self.bot.open_button(lang))
                    if sent:
                        self.db.kv_set(f"reply:{owner}:{sent}", json.dumps({"t": "mail", "acc": acc["id"], "uid": m["uid"], "folder": "INBOX"}))

    async def on_reply(self, user: dict, text: str, ref: dict) -> bool:
        """Reply in Telegram to a "new letter" notification -> an e-mail answer to that letter."""
        if ref.get("t") != "mail" or not text:
            return False
        uid = user["tg_id"]
        if not (self.db.can_use("mail", uid) or self.db.entitled(uid, "mail") or uid == self.cfg.owner_id):
            return False
        got = self.db.mail_account(str(ref.get("acc")), uid)
        if not got:
            return False
        acc, blob = got
        password = crypto.decrypt(self.cfg.master_key, uid, blob)
        folder, num = str(ref.get("folder") or "INBOX"), int(ref.get("uid") or 0)
        try:
            orig = await self._imap(acc, password, lambda m: mail.read_message(m, folder, num, mark_seen=True))
            to = ", ".join(f"{a['name']} <{a['email']}>" if a["name"] else a["email"] for a in (orig["reply_to"] or orig["from"]))
            subject = orig["subject"] if orig["subject"].lower().startswith("re:") else f"Re: {orig['subject']}"
            body = text + (f"\n\n-- \n{acc['signature']}" if acc.get("signature") else "")
            msg, envelope = mail.build(acc, to, subject, body, reply={"message_id": orig["message_id"], "references": orig["references"]})
            raw = await asyncio.to_thread(mail.send, acc, password, msg, envelope)
            await self._imap(acc, password, lambda m: mail.set_flag(m, folder, [num], "\\Answered", True))
            if "gmail.com" not in acc["smtp_host"]:
                await self._imap(acc, password, lambda m: mail.append_sent(m, raw))
        except mail.MailError:
            return False
        return True

    async def run(self) -> None:
        await asyncio.sleep(20)
        while True:
            try:
                for a in self.db.all_mail_accounts():
                    if self.db.can_use("mail", a["owner"]) or self.db.entitled(a["owner"], "mail") or a["owner"] == self.cfg.owner_id:
                        await self.check_account(a)
                self.pool.prune()
            except Exception:  # noqa: BLE001
                log.exception("mail loop failed")
            await asyncio.sleep(CHECK_EVERY)
