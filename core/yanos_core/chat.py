"""Messages (app "chat"): personal chats (two people) and groups with channels, pictures and files, emoji (just text).

Nobody can find a chat from outside: you see only the chats you are in. A personal chat is started by YanOS ID or
with someone you already share a group with. Pictures and files sent in a chat live in Telegram (the storage chat)
and are not put on anybody's Drive; a member can save one to their Drive or Books.
Telegram notifications: every personal message at once, groups at most once per 15 min per member. Answering such a
notification with Reply in Telegram posts the answer into the chat (bot.reply_hooks).
Live: the open chat asks for news every few seconds (new messages, read marks, reactions, deleted messages through a
revision number). Presence ("online", "seen 5 min ago"), a status ("At work 💼") and the profile photo are visible only to
people who share a chat with you; "online" can be hidden.
"""
from __future__ import annotations

import json
import re
import secrets
import time

from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .fmt import esc

CHANNEL_RE = re.compile(r"^[\w-]{1,24}$", re.UNICODE)
NOTIFY_EVERY = 15 * 60
MAX_TEXT = 4000
FILE_LIMIT = 20 * 1024 * 1024
IMAGE = ("image/jpeg", "image/png", "image/gif", "image/webp")
REACTIONS = ("👍", "❤️", "😂", "😮", "😢", "🔥", "👏", "🙏", "🎉", "👌")
ONLINE = 90                    # seconds since the last request that still count as "online"
PHOTO_LIMIT = 320 * 1024       # an own profile photo (the app crops it to 512 px first)
TG_PHOTO_DAYS = 7              # how long a Telegram profile photo is kept before asking Telegram again


def _emoji(v) -> str:
    """One emoji (with its joiners / skin tones) or nothing: letters, digits and symbols are not accepted."""
    s = str(v or "").strip()[:16]
    if not s or any(ch.isalnum() or ch in "<>&\"'`" for ch in s):
        return ""
    return s if any(ord(ch) >= 0x2190 for ch in s) else ""


class Chat:
    def __init__(self, db, bot, is_owner, can_use):
        self.db, self.bot, self._is_owner, self._can_use = db, bot, is_owner, can_use
        self.cache = None          # set by the launcher (local copies of Telegram files)
        self._seen: dict[int, float] = {}
        self.ai = None             # set by the launcher: ai(uid, system, messages, json_mode) with the person's own AI key
        self.library = None        # Books: a book sent in a chat can be added to the shelf

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/chat", self.list), Route("/api/chat", self.create, methods=["POST"]),
            Route("/api/chat/dm", self.dm, methods=["POST"]), Route("/api/chat/people", self.people),
            Route("/api/chat/invites/{cid}", self.answer_invite, methods=["POST"]),
            Route("/api/chat/share", self.share, methods=["POST"]),
            Route("/api/chat/{cid}", self.info), Route("/api/chat/{cid}", self.update, methods=["PUT"]),
            Route("/api/chat/{cid}/members", self.add_member, methods=["POST"]),
            Route("/api/chat/{cid}/members/{tg:int}", self.remove_member, methods=["DELETE"]),
            Route("/api/chat/{cid}/messages", self.messages), Route("/api/chat/{cid}/messages", self.post, methods=["POST"]),
            Route("/api/chat/{cid}/messages/{mid:int}", self.delete_message, methods=["DELETE"]),
            Route("/api/chat/{cid}/messages/{mid:int}/save", self.save_attachment, methods=["POST"]),
            Route("/api/chat/{cid}/messages/{mid:int}/send", self.send_to_me, methods=["POST"]),
            Route("/api/chat/{cid}/upload", self.upload, methods=["POST"]),
            Route("/api/chat/{cid}/file/{mid:int}", self.file),
            Route("/api/chat/{cid}/state", self.state),
            Route("/api/chat/{cid}/ai", self.ai_help, methods=["POST"]),
            Route("/api/chat/{cid}/messages/{mid:int}/pin", self.pin, methods=["POST"]),
            Route("/api/chat/{cid}/media", self.media),
            Route("/api/chat/{cid}/list", self.list_items), Route("/api/chat/{cid}/list", self.add_item, methods=["POST"]),
            Route("/api/chat/{cid}/list/{iid:int}", self.set_item, methods=["PUT"]),
            Route("/api/chat/{cid}/list/{iid:int}", self.del_item, methods=["DELETE"]),
            Route("/api/chat/{cid}/messages/{mid:int}/react", self.react, methods=["POST"]),
            Route("/api/chat/{cid}/messages/{mid:int}/reads", self.reads),
            Route("/api/chat-me", self.my_profile), Route("/api/chat-me", self.set_profile, methods=["PUT"]),
            Route("/api/chat-me/photo", self.set_photo, methods=["POST"]),
            Route("/api/avatar/{tg:int}", self.avatar),
            Route("/api/people/{tg:int}", self.person),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    # --- helpers -------------------------------------------------------------------
    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    def _member(self, cid: str, uid: int) -> dict | None:
        rows = self._q("SELECT * FROM chat_members WHERE chat=? AND tg_id=?", (cid, uid))
        return dict(rows[0]) if rows else None

    def _chat(self, cid: str) -> dict | None:
        rows = self._q("SELECT * FROM chats WHERE id=?", (cid,))
        return dict(rows[0]) if rows else None

    def _ok(self, request: Request) -> bool:
        return self._can_use(request, "chat")

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _name(self, tg_id: int) -> str:
        u = self.db.get_user(tg_id) or {}
        return u.get("nickname") or u.get("first_name") or str(u.get("yanos_id") or tg_id)

    # --- presence, status, photo --------------------------------------------------------
    def touch(self, uid: int) -> None:
        """Called on every request of a signed-in person (at most every 30 s writes)."""
        now = time.time()
        if now - self._seen.get(uid, 0) < 30:
            return
        self._seen[uid] = now
        self._q("INSERT INTO presence(tg_id, seen) VALUES (?, ?) ON CONFLICT(tg_id) DO UPDATE SET seen=excluded.seen", (uid, int(now)))

    def _pres_row(self, tg: int) -> dict:
        rows = self._q("SELECT tg_id, seen, status, emoji, until, show_online, avatar, photo_v FROM presence WHERE tg_id=?", (tg,))
        return dict(rows[0]) if rows else {"tg_id": tg, "seen": 0, "status": "", "emoji": "", "until": 0, "show_online": 1, "avatar": "tg", "photo_v": 0}

    def presence(self, tg: int) -> dict:
        p, now = self._pres_row(tg), int(time.time())
        live = not p["until"] or p["until"] > now
        return {"online": bool(p["show_online"]) and now - p["seen"] < ONLINE, "seen": p["seen"] if p["show_online"] else None,
                "status": p["status"] if live else "", "emoji": p["emoji"] if live else "", "av": self._av(p)}

    def _av(self, p: dict) -> int:
        """0 = no photo; otherwise a version for the picture URL."""
        if p["avatar"] == "none":
            return 0
        if p["avatar"] == "own":
            return p["photo_v"] or 0
        got = self.db.kv_get(f"tgphoto:{p['tg_id']}")
        if got:
            g = json.loads(got)
            return 0 if not g.get("fid") else int(g.get("at", 1)) % 100000 or 1
        return 1                                   # not asked yet: try once

    def together(self, a: int, b: int) -> bool:
        """Are a and b in any chat together (to invite someone to an event, they may still decline)?"""
        return a == b or bool(self._q("SELECT 1 FROM chat_members x JOIN chat_members y ON x.chat=y.chat WHERE x.tg_id=? AND y.tg_id=? LIMIT 1", (a, b)))

    def _shares(self, a: int, b: int) -> bool:
        """May a see b's presence, status and photo? When they share a group, or b has written to a in a personal chat
        (starting a chat by someone's YanOS ID does not reveal anything about them until they answer)."""
        return a == b or bool(self._q(
            "SELECT 1 FROM chat_members x JOIN chat_members y ON x.chat=y.chat JOIN chats c ON c.id=x.chat WHERE x.tg_id=? AND y.tg_id=? "
            "AND (c.kind!='dm' OR EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat=c.id AND m.tg_id=?)) LIMIT 1", (a, b, b)))

    def _bump(self, cid: str) -> None:
        self._q("UPDATE chats SET rev=rev+1 WHERE id=?", (cid,))

    def _reactions(self, cid: str, uid: int, first: int) -> dict:
        out: dict[str, list] = {}
        for r in self._q("SELECT msg, emoji, COUNT(*) n, MAX(tg_id=?) mine FROM chat_reactions WHERE chat=? AND msg>=? GROUP BY msg, emoji ORDER BY MIN(ts)",
                         (uid, cid, first)):
            out.setdefault(str(r["msg"]), []).append({"e": r["emoji"], "n": r["n"], "mine": bool(r["mine"])})
        return out

    def _read_upto(self, cid: str, uid: int) -> int:
        rows = self._q("SELECT MAX(last_read) FROM chat_members WHERE chat=? AND tg_id!=?", (cid, uid))
        return rows[0][0] or 0

    def _chat_admin(self, chat: dict, uid: int, me: dict) -> bool:
        """Who runs a chat: its owner — or, in a company chat, the company's owner and admins (whatever they once were in the chat)."""
        if chat.get("org"):
            r = self._q("SELECT role FROM org_members WHERE org=? AND tg_id=?", (chat["org"], uid))
            return bool(r) and r[0][0] in ("owner", "admin")
        return me["role"] == "owner"

    _lookups: dict = {}

    def lookup_ok(self, uid: int) -> bool:
        """At most 20 searches by YanOS ID an hour per person (IDs are short, guessing must not pay off)."""
        now = time.time()
        hits = [t for t in Chat._lookups.get(uid, []) if now - t < 3600]
        if len(hits) >= 20:
            return False
        Chat._lookups[uid] = hits + [now]
        return True

    def _peer(self, cid: str, uid: int) -> int | None:
        rows = self._q("SELECT tg_id FROM chat_members WHERE chat=? AND tg_id!=? LIMIT 1", (cid, uid))
        return rows[0][0] if rows else None

    def _title(self, chat: dict, uid: int) -> str:
        if chat.get("kind") == "dm":
            peer = self._peer(chat["id"], uid)
            return self._name(peer) if peer else "—"
        return chat["name"]

    @staticmethod
    def _preview(text: str, attach: str, lang: str = "en") -> str:
        if attach:
            a = json.loads(attach)
            label = i18n.t("chat.photo", lang) if a.get("t") == "image" else i18n.t("chat.voice", lang) if a.get("t") == "voice" \
                else i18n.t("chat.file", lang) + ": " + a.get("name", "")
            return f"[{label}] {text}".strip()
        return text

    def _insert(self, cid: str, channel: str, uid: int, text: str, attach: dict | None = None) -> int:
        now = int(time.time())
        with self.db._lock:
            cur = self.db._conn.execute("INSERT INTO chat_messages(chat, channel, tg_id, text, ts, attach) VALUES (?,?,?,?,?,?)",
                                        (cid, channel, uid, text, now, json.dumps(attach, ensure_ascii=False) if attach else ""))
            msg_id = cur.lastrowid
        self._q("UPDATE chat_members SET last_read=? WHERE chat=? AND tg_id=?", (msg_id, cid, uid))
        return msg_id

    # --- list, people, starting chats -------------------------------------------------
    async def list(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        uid = self._uid(request)
        rows = self._q("SELECT c.id, c.name, c.owner, c.kind, c.org, m.last_read, m.muted, "
                       "(SELECT COUNT(*) FROM chat_messages x WHERE x.chat=c.id AND x.id>m.last_read AND x.tg_id!=?) AS unread, "
                       "(SELECT MAX(ts) FROM chat_messages x WHERE x.chat=c.id) AS last_ts, "
                       "(SELECT COUNT(*) FROM chat_members y WHERE y.chat=c.id) AS members "
                       "FROM chats c JOIN chat_members m ON m.chat=c.id AND m.tg_id=? ORDER BY COALESCE(last_ts, c.created_at) DESC", (uid, uid))
        out = []
        for r in rows:
            r = dict(r)
            last = self._q("SELECT tg_id, text, attach FROM chat_messages WHERE chat=? ORDER BY id DESC LIMIT 1", (r["id"],))
            peer = self._peer(r["id"], uid) if r["kind"] == "dm" else None
            out.append({**r, "title": self._title(r, uid), "peer": peer, "pres": self.presence(peer) if peer else None,
                        "peer_yanos_id": (self.db.get_user(peer) or {}).get("yanos_id") if peer else None,
                        "last": {"mine": last[0]["tg_id"] == uid, "name": self._name(last[0]["tg_id"]),
                                 "text": self._preview(last[0]["text"], last[0]["attach"], i18n.user_lang(request.state.user))[:120]} if last else None})
        invites = [{"chat": r["chat"], "name": r["name"], "by": self._name(r["by"]),
                    "members": self._q("SELECT COUNT(*) FROM chat_members WHERE chat=?", (r["chat"],))[0][0]}
                   for r in self._q("SELECT i.chat, i.by, c.name FROM chat_invites i JOIN chats c ON c.id=i.chat WHERE i.tg_id=? ORDER BY i.ts DESC", (uid,))]
        return JSONResponse({"chats": out, "invites": invites})

    async def answer_invite(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        rows = self._q("SELECT by FROM chat_invites WHERE chat=? AND tg_id=?", (cid, uid))
        if not rows or not self._chat(cid):
            return Response(status_code=404)
        self._q("DELETE FROM chat_invites WHERE chat=? AND tg_id=?", (cid, uid))
        if (await request.json()).get("accept"):
            self._q("INSERT OR IGNORE INTO chat_members(chat, tg_id) VALUES (?,?)", (cid, uid))
            return JSONResponse({"ok": True, "id": cid})
        return JSONResponse({"ok": True})

    async def people(self, request: Request) -> Response:
        """People you can write to directly: everyone you share a chat with."""
        if not self._ok(request):
            return Response(status_code=404)
        uid = self._uid(request)
        ids = {r[0] for r in self._q("SELECT DISTINCT b.tg_id FROM chat_members a JOIN chat_members b ON a.chat=b.chat "
                                     "WHERE a.tg_id=? AND b.tg_id!=?", (uid, uid))}
        return JSONResponse({"people": sorted(({"tg_id": i, "name": self._name(i), "yanos_id": (self.db.get_user(i) or {}).get("yanos_id"), "pres": self.presence(i)}
                                               for i in ids), key=lambda p: p["name"].lower())})

    async def create(self, request: Request) -> Response:
        if not self._ok(request):
            return Response(status_code=404)
        name = str((await request.json()).get("name", "")).strip()[:60]
        if not name:
            return Response(status_code=400)
        cid, uid = secrets.token_urlsafe(8), self._uid(request)
        self._q("INSERT INTO chats(id, name, owner, created_at, kind) VALUES (?,?,?,?, 'group')", (cid, name, uid, int(time.time())))
        self._q("INSERT INTO chat_members(chat, tg_id, role) VALUES (?,?, 'owner')", (cid, uid))
        return JSONResponse({"id": cid})

    async def dm(self, request: Request) -> Response:
        """Open (or start) a personal chat with someone: by YanOS ID, or a person you share a chat with."""
        if not self._ok(request):
            return Response(status_code=404)
        uid, b = self._uid(request), await request.json()
        target, org = None, int(b.get("org") or 0) if str(b.get("org") or "0").isdigit() else 0
        if org:                                       # a company chat between two members of that company
            both = self._q("SELECT COUNT(*) FROM org_members WHERE org=? AND tg_id IN (?, ?)", (org, uid, int(b.get("tg_id") or 0)))[0][0]
            if both != 2 or int(b.get("tg_id") or 0) == uid:
                return JSONResponse({"error": "not_found"}, status_code=404)
            target = self.db.get_user(int(b["tg_id"]))
        elif b.get("yanos_id"):
            if not self.lookup_ok(uid):
                return JSONResponse({"error": "rate_limit"}, status_code=429)
            target = self.db.find_by_yanos_id(str(b["yanos_id"]))
        elif str(b.get("tg_id", "")).isdigit():
            t = int(b["tg_id"])
            shared = self._q("SELECT 1 FROM chat_members a JOIN chat_members b ON a.chat=b.chat WHERE a.tg_id=? AND b.tg_id=? LIMIT 1", (uid, t))
            target = self.db.get_user(t) if shared else None
        if not target or target["tg_id"] == uid or target.get("status") != "approved":
            return JSONResponse({"error": "not_found"}, status_code=404)
        t = target["tg_id"]
        rows = self._q("SELECT c.id FROM chats c JOIN chat_members a ON a.chat=c.id AND a.tg_id=? JOIN chat_members b ON b.chat=c.id AND b.tg_id=? "
                       "WHERE c.kind='dm' AND c.org=? LIMIT 1", (uid, t, org))
        if rows:
            return JSONResponse({"id": rows[0][0]})
        cid = secrets.token_urlsafe(8)
        self._q("INSERT INTO chats(id, name, owner, created_at, kind, org) VALUES (?, '', ?, ?, 'dm', ?)", (cid, uid, int(time.time()), org))
        self._q("INSERT INTO chat_members(chat, tg_id, role) VALUES (?,?, 'member'), (?,?, 'member')", (cid, uid, cid, t))
        return JSONResponse({"id": cid})

    # --- one chat -----------------------------------------------------------------------
    async def info(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        chat, me = self._chat(cid), self._member(cid, uid)
        if not chat or not me or not self._ok(request):
            return Response(status_code=404)
        members = [{"tg_id": r["tg_id"], "role": r["role"], "name": self._name(r["tg_id"]),
                    "yanos_id": (self.db.get_user(r["tg_id"]) or {}).get("yanos_id"), "pres": self.presence(r["tg_id"])}
                   for r in self._q("SELECT * FROM chat_members WHERE chat=?", (cid,))]
        return JSONResponse({"id": cid, "kind": chat.get("kind") or "group", "name": self._title(chat, uid),
                             "channels": json.loads(chat["channels"]), "org": chat.get("org") or 0, "is_admin": me["role"] == "owner" and chat.get("kind") != "dm",
                             "muted": bool(me["muted"]), "members": members, "me": uid})

    async def update(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        me, chat = self._member(cid, uid), self._chat(cid)
        if not me or not chat:
            return Response(status_code=404)
        b = await request.json()
        if "muted" in b:
            self._q("UPDATE chat_members SET muted=? WHERE chat=? AND tg_id=?", (int(bool(b["muted"])), cid, uid))
        if self._chat_admin(chat, uid, me) and chat.get("kind") != "dm":
            if b.get("name"):
                self._q("UPDATE chats SET name=? WHERE id=?", (str(b["name"])[:60], cid))
            if isinstance(b.get("channels"), list):
                chans = [c for c in (str(x).strip().lower() for x in b["channels"]) if CHANNEL_RE.match(c)][:20] or ["general"]
                self._q("UPDATE chats SET channels=? WHERE id=?", (json.dumps(list(dict.fromkeys(chans))), cid))
        return JSONResponse({"ok": True})

    async def add_member(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        me, chat = self._member(cid, uid), self._chat(cid)
        if not me or me["role"] != "owner" or not chat or chat.get("kind") == "dm" or chat.get("org"):   # company chats: the company decides who is in
            return Response(status_code=404)
        b = await request.json()
        if b.get("yanos_id") and not self.lookup_ok(uid):
            return JSONResponse({"error": "rate_limit"}, status_code=429)
        target = self.db.find_by_yanos_id(str(b.get("yanos_id", ""))) if b.get("yanos_id") else None
        if not target and str(b.get("tg_id", "")).isdigit():     # someone the owner already shares a chat with
            t = int(b["tg_id"])
            if self._q("SELECT 1 FROM chat_members a JOIN chat_members b ON a.chat=b.chat WHERE a.tg_id=? AND b.tg_id=? LIMIT 1", (uid, t)):
                target = self.db.get_user(t)
        if not target:
            return JSONResponse({"error": "not_found"}, status_code=404)
        if self._member(cid, target["tg_id"]):
            return JSONResponse({"ok": True, "name": self._name(target["tg_id"])})
        self._q("INSERT OR REPLACE INTO chat_invites(chat, tg_id, by, ts) VALUES (?,?,?,?)", (cid, target["tg_id"], uid, int(time.time())))   # they decide
        if getattr(self, "notify", None):
            self.notify(target["tg_id"], "chat_invite", {"name": self._name(uid), "chat": chat["name"]}, "/#/a/chat")
        lang = i18n.user_lang(target)
        await self.bot.send(target["tg_id"], i18n.t("bot.chat_added", lang, name=esc(chat["name"])), reply_markup=self.bot.open_button(lang))
        return JSONResponse({"ok": True, "invited": True, "name": self._name(target["tg_id"])})

    async def remove_member(self, request: Request) -> Response:
        cid, uid, target = request.path_params["cid"], self._uid(request), request.path_params["tg"]
        me, chat = self._member(cid, uid), self._chat(cid)
        if not me or not chat or (target != uid and not self._chat_admin(chat, uid, me)):
            return Response(status_code=404)
        if chat.get("org") and target != uid and self._q("SELECT 1 FROM org_members WHERE org=? AND tg_id=? AND role='owner'", (chat["org"], target)):
            return Response(status_code=403)              # the company owner can not be put out of a company chat
        self._q("DELETE FROM chat_members WHERE chat=? AND tg_id=?", (cid, target))
        if not self._q("SELECT 1 FROM chat_members WHERE chat=?", (cid,)):
            self._q("DELETE FROM chat_messages WHERE chat=?", (cid,))
            self._q("DELETE FROM chats WHERE id=?", (cid,))
        elif me["role"] == "owner" and target == uid:  # owner leaves: pass ownership on
            nxt = self._q("SELECT tg_id FROM chat_members WHERE chat=? LIMIT 1", (cid,))[0][0]
            self._q("UPDATE chat_members SET role='owner' WHERE chat=? AND tg_id=?", (cid, nxt))
            self._q("UPDATE chats SET owner=? WHERE id=?", (nxt, cid))
        return JSONResponse({"ok": True})

    # --- messages -----------------------------------------------------------------------
    async def messages(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid):
            return Response(status_code=404)
        channel = request.query_params.get("channel", "general")
        after = int(request.query_params.get("after", "0") or 0)
        rows = self._q("SELECT * FROM (SELECT id, tg_id, text, ts, attach FROM chat_messages WHERE chat=? AND channel=? AND id>? "
                       "ORDER BY id DESC LIMIT 200) ORDER BY id", (cid, channel, after))
        names, out = {}, []
        for r in rows:
            names.setdefault(r["tg_id"], self._name(r["tg_id"]))
            a = json.loads(r["attach"]) if r["attach"] else None
            out.append({"id": r["id"], "tg_id": r["tg_id"], "name": names[r["tg_id"]], "text": r["text"], "ts": r["ts"], "mine": r["tg_id"] == uid,
                        "attach": {k: a.get(k) for k in ("t", "name", "size", "mime", "book", "dur")} | {"url": f"/api/chat/{cid}/file/{r['id']}"} if a else None})
        if out:
            self._q("UPDATE chat_members SET last_read=MAX(last_read, ?) WHERE chat=? AND tg_id=?", (out[-1]["id"], cid, uid))
            re_ = self._reactions(cid, uid, out[0]["id"])
            for m in out:
                m["re"] = re_.get(str(m["id"]), [])
        return JSONResponse({"messages": out, **self._live(cid, uid)})

    def _live(self, cid: str, uid: int) -> dict:
        chat = self._chat(cid) or {}
        peer = self._peer(cid, uid) if chat.get("kind") == "dm" else None
        return {"rev": chat.get("rev", 0), "read": self._read_upto(cid, uid), "peer": self.presence(peer) if peer else None, "pins": self._pins(cid)}

    def _pins(self, cid: str) -> list[dict]:
        rows = self._q("SELECT m.id, m.tg_id, m.text, m.attach, m.ts FROM chat_pins p JOIN chat_messages m ON m.id=p.msg WHERE p.chat=? ORDER BY p.ts DESC LIMIT 50", (cid,))
        return [{"id": r["id"], "name": self._name(r["tg_id"]), "text": self._preview(r["text"], r["attach"])[:200], "ts": r["ts"]} for r in rows]

    async def pin(self, request: Request) -> Response:
        """Pin or unpin a message for everyone in the chat (in groups: the chat's admins; in personal chats: both)."""
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        me, chat = self._member(cid, uid), self._chat(cid)
        if not me or not chat or not self._q("SELECT 1 FROM chat_messages WHERE id=? AND chat=?", (mid, cid)):
            return Response(status_code=404)
        if chat.get("kind") != "dm" and not self._chat_admin(chat, uid, me):
            return Response(status_code=403)
        if self._q("SELECT 1 FROM chat_pins WHERE chat=? AND msg=?", (cid, mid)):
            self._q("DELETE FROM chat_pins WHERE chat=? AND msg=?", (cid, mid))
        else:
            self._q("INSERT INTO chat_pins(chat, msg, by, ts) VALUES (?,?,?,?)", (cid, mid, uid, int(time.time())))
        self._bump(cid)
        return JSONResponse({"pins": self._pins(cid)})

    async def media(self, request: Request) -> Response:
        """Pictures, voice messages and files sent in a chat (newest first) — for the side panel."""
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid):
            return Response(status_code=404)
        out = []
        for r in self._q("SELECT id, tg_id, attach, ts FROM chat_messages WHERE chat=? AND attach!='' ORDER BY id DESC LIMIT 200", (cid,)):
            a = json.loads(r["attach"])
            out.append({"id": r["id"], "t": a.get("t"), "name": a.get("name", ""), "size": a.get("size", 0), "ts": r["ts"], "from": self._name(r["tg_id"]),
                        "url": f"/api/chat/{cid}/file/{r['id']}"})
        return JSONResponse({"items": out})

    async def state(self, request: Request) -> Response:
        """What changed in the loaded part of a chat: which messages still exist, reactions, read mark."""
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid):
            return Response(status_code=404)
        first = int(request.query_params.get("from", "0") or 0)
        channel = request.query_params.get("channel", "general")
        ids = [r[0] for r in self._q("SELECT id FROM chat_messages WHERE chat=? AND channel=? AND id>=?", (cid, channel, first))]
        return JSONResponse({"ids": ids, "re": self._reactions(cid, uid, first), **self._live(cid, uid)})

    async def react(self, request: Request) -> Response:
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        if not self._member(cid, uid) or not self._q("SELECT 1 FROM chat_messages WHERE id=? AND chat=?", (mid, cid)):
            return Response(status_code=404)
        emoji = str((await request.json()).get("emoji") or "")
        if emoji and emoji not in REACTIONS:
            return Response(status_code=400)
        cur = self._q("SELECT emoji FROM chat_reactions WHERE msg=? AND tg_id=?", (mid, uid))
        if not emoji or (cur and cur[0][0] == emoji):            # the same one again takes it back
            self._q("DELETE FROM chat_reactions WHERE msg=? AND tg_id=?", (mid, uid))
        else:
            self._q("INSERT INTO chat_reactions(msg, chat, tg_id, emoji, ts) VALUES (?,?,?,?,?) ON CONFLICT(msg, tg_id) DO UPDATE SET emoji=excluded.emoji, ts=excluded.ts",
                    (mid, cid, uid, emoji, int(time.time())))
        self._bump(cid)
        return JSONResponse({"ok": True, "re": self._reactions(cid, uid, mid).get(str(mid), [])})

    async def reads(self, request: Request) -> Response:
        """Who has read a message (groups) — members whose read mark passed it, the author not counted."""
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        if not self._member(cid, uid):
            return Response(status_code=404)
        rows = self._q("SELECT tg_id FROM chat_messages WHERE id=? AND chat=?", (mid, cid))
        if not rows:
            return Response(status_code=404)
        author = rows[0][0]
        who = [r[0] for r in self._q("SELECT tg_id FROM chat_members WHERE chat=? AND last_read>=? AND tg_id!=?", (cid, mid, author))]
        react = {r[0]: r[1] for r in self._q("SELECT tg_id, emoji FROM chat_reactions WHERE msg=?", (mid,))}
        return JSONResponse({"people": [{"tg_id": t, "name": self._name(t), "emoji": react.get(t, ""), "av": self.presence(t)["av"]} for t in who]})

    # --- AI help in a chat (the person's own AI key; only messages of a chat they are in) ----
    async def ai_help(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid) or not self.ai:
            return Response(status_code=404)
        b = await request.json()
        action, lang = str(b.get("action") or ""), i18n.NAMES.get(i18n.user_lang(request.state.user), "English")
        text = str(b.get("text") or "").strip()[:4000]
        to = str(b.get("to") or "")[:20] or lang

        def history(n):
            rows = self._q("SELECT tg_id, text, attach FROM chat_messages WHERE chat=? ORDER BY id DESC LIMIT ?", (cid, n))
            return "\n".join(f"{'Me' if r['tg_id'] == uid else self._name(r['tg_id'])}: {self._preview(r['text'], r['attach'])[:500]}" for r in reversed(rows))
        if action == "summary":
            system, prompt, js = f"Summarise this chat for the reader in {lang}: the main points, decisions and open questions, as a short list. Plain text, '- ' bullets.", history(80), False
        elif action == "replies":
            system = (f"Suggest three short, natural replies the reader ('Me') could send next, in the language of the chat. Answer JSON only: "
                      '{"replies": ["...", "...", "..."]}')
            prompt, js = history(20), True
        elif action == "rewrite" and text:
            system, prompt, js = "Improve this message: clear, friendly, correct spelling and grammar, same language, same meaning. Answer with the message only.", text, False
        elif action == "translate" and text:
            system, prompt, js = f"Translate into {to}. Answer with the translation only.", text, False
        elif action == "explain" and text:
            system, prompt, js = f"Explain briefly in {lang} what this message means (slang, references, tone).", text, False
        else:
            return Response(status_code=400)
        try:
            out = await self.ai(uid, system, [{"role": "user", "text": prompt or "(empty chat)"}], js)
        except Exception as e:  # noqa: BLE001 — the AI module raises its own error with a short reason
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        if js:
            try:
                data = json.loads(out[out.index("{"):out.rindex("}") + 1])
                return JSONResponse({"replies": [str(x)[:300] for x in (data.get("replies") or [])][:3]})
            except (ValueError, AttributeError):
                return JSONResponse({"replies": []})
        return JSONResponse({"text": out.strip()[:6000]})

    # --- the shared list of a chat --------------------------------------------------------
    def _items(self, cid: str) -> list[dict]:
        return [{"id": r["id"], "text": r["text"], "done": bool(r["done"]), "by": self._name(r["by"]), "done_by": self._name(r["done_by"]) if r["done_by"] else ""}
                for r in self._q("SELECT * FROM chat_list WHERE chat=? ORDER BY done, id", (cid,))]

    async def list_items(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid):
            return Response(status_code=404)
        return JSONResponse({"items": self._items(cid)})

    async def add_item(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        if not self._member(cid, uid):
            return Response(status_code=404)
        lines = [x.strip()[:200] for x in str((await request.json()).get("text") or "").split("\n") if x.strip()][:30]
        if self._q("SELECT COUNT(*) FROM chat_list WHERE chat=?", (cid,))[0][0] + len(lines) > 300:
            return JSONResponse({"error": "too_many"}, status_code=400)
        for t in lines:
            self._q("INSERT INTO chat_list(chat, text, by, ts) VALUES (?,?,?,?)", (cid, t, uid, int(time.time())))
        return JSONResponse({"items": self._items(cid)})

    async def set_item(self, request: Request) -> Response:
        cid, uid, iid = request.path_params["cid"], self._uid(request), request.path_params["iid"]
        if not self._member(cid, uid):
            return Response(status_code=404)
        b = await request.json()
        if "done" in b:
            self._q("UPDATE chat_list SET done=?, done_by=? WHERE id=? AND chat=?", (int(bool(b["done"])), uid if b["done"] else 0, iid, cid))
        if str(b.get("text") or "").strip():
            self._q("UPDATE chat_list SET text=? WHERE id=? AND chat=?", (str(b["text"]).strip()[:200], iid, cid))
        return JSONResponse({"items": self._items(cid)})

    async def del_item(self, request: Request) -> Response:
        cid, uid, iid = request.path_params["cid"], self._uid(request), request.path_params["iid"]
        if not self._member(cid, uid):
            return Response(status_code=404)
        if iid == 0:                                       # 0 = clear everything that is done
            self._q("DELETE FROM chat_list WHERE chat=? AND done=1", (cid,))
        else:
            self._q("DELETE FROM chat_list WHERE id=? AND chat=?", (iid, cid))
        return JSONResponse({"items": self._items(cid)})

    # --- my chat profile: status, "online" visibility, photo ----------------------------
    async def my_profile(self, request: Request) -> Response:
        uid = self._uid(request)
        p = self._pres_row(uid)
        return JSONResponse({**self.presence(uid), "until": p["until"], "show_online": bool(p["show_online"]), "avatar": p["avatar"],
                             "name": self._name(uid)})

    async def set_profile(self, request: Request) -> Response:
        uid, b = self._uid(request), await request.json()
        self._q("INSERT OR IGNORE INTO presence(tg_id, seen) VALUES (?, ?)", (uid, int(time.time())))
        if "status" in b:
            hours = b.get("hours")
            until = int(time.time() + float(hours) * 3600) if isinstance(hours, (int, float)) and 0 < hours <= 24 * 30 else 0
            self._q("UPDATE presence SET status=?, emoji=?, until=? WHERE tg_id=?",
                    (str(b.get("status") or "").strip()[:60], _emoji(b.get("emoji")), until, uid))
        if "show_online" in b:
            self._q("UPDATE presence SET show_online=? WHERE tg_id=?", (int(bool(b["show_online"])), uid))
        if b.get("avatar") in ("tg", "none", "own"):
            if b["avatar"] == "tg":
                self.db.kv_set(f"tgphoto:{uid}", "")                 # ask Telegram again
                if self.cache:
                    self.cache.drop(f"avatar-{uid}")
            self._q("UPDATE presence SET avatar=? WHERE tg_id=?", (b["avatar"], uid))
        if "name" in b and str(b["name"]).strip():
            self.db.update_profile(uid, nickname=str(b["name"]).strip()[:32])
        return await self.my_profile(request)

    async def set_photo(self, request: Request) -> Response:
        uid = self._uid(request)
        body = await request.body()
        if not body or len(body) > PHOTO_LIMIT or not (body[:3] == b"\xff\xd8\xff" or body[:8] == b"\x89PNG\r\n\x1a\n" or body[8:12] == b"WEBP"):
            return JSONResponse({"error": "bad_photo"}, status_code=400)
        self._q("INSERT OR IGNORE INTO presence(tg_id, seen) VALUES (?, ?)", (uid, int(time.time())))
        self._q("UPDATE presence SET photo=?, photo_v=photo_v+1, avatar='own' WHERE tg_id=?", (body, uid))
        return await self.my_profile(request)

    CARD_FIELDS = ("bio", "city", "birthday", "website", "work", "real_name")

    async def person(self, request: Request) -> Response:
        """Someone's card, as they chose to show it: only to people they share a chat with; each field "everyone" or "only me"."""
        uid, tg = self._uid(request), request.path_params["tg"]
        if not self.together(uid, tg):
            return Response(status_code=404)
        u = self.db.get_user(tg) or {}
        row = self.db.doc("prefs", tg, "profile", "card")
        card = json.loads(row["data"]) if row else {}
        show = card.get("show") or {}
        visible = self._shares(uid, tg)                    # nothing personal before they have answered a chat started by ID
        out = {"tg_id": tg, "name": self._name(tg), "yanos_id": u.get("yanos_id"), "pres": self.presence(tg) if visible else None, "fields": {}}
        if visible:
            for k in self.CARD_FIELDS:
                if show.get(k, "all" if k == "bio" else "me") == "all":
                    v = (" ".join(x for x in (u.get("real_first", ""), u.get("real_last", "")) if x) if k == "real_name" else
                         u.get("bio", "") if k == "bio" else str(card.get(k) or ""))
                    if v:
                        out["fields"][k] = v[:300]
        return JSONResponse(out)

    async def avatar(self, request: Request) -> Response:
        """A profile photo — only for yourself and people you share a chat with."""
        uid, tg = self._uid(request), request.path_params["tg"]
        if not self._shares(uid, tg):
            return Response(status_code=404)
        p = self._pres_row(tg)
        head = {"cache-control": "private, max-age=86400", "x-content-type-options": "nosniff"}
        if p["avatar"] == "none":
            return Response(status_code=404)
        if p["avatar"] == "own":
            rows = self._q("SELECT photo FROM presence WHERE tg_id=?", (tg,))
            data = rows[0][0] if rows else None
            if not data:
                return Response(status_code=404)
            mime = "image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg"
            return Response(bytes(data), media_type=mime, headers=head)
        got = json.loads(self.db.kv_get(f"tgphoto:{tg}") or "{}")
        if not got or time.time() - got.get("at", 0) > TG_PHOTO_DAYS * 86400:
            try:                                         # the photo the person has in Telegram (if their privacy allows it)
                ph = await self.bot.api("getUserProfilePhotos", user_id=tg, limit=1)
                sizes = (ph.get("photos") or [[]])[0] if isinstance(ph, dict) else []
                fid = (next((s for s in sizes if s.get("width", 0) >= 160), sizes[-1]) if sizes else {}).get("file_id", "")
            except Exception:  # noqa: BLE001
                fid = got.get("fid", "")
            got = {"fid": fid, "at": int(time.time())}
            self.db.kv_set(f"tgphoto:{tg}", json.dumps(got))
            if self.cache:
                self.cache.drop(f"avatar-{tg}")
        if not got.get("fid") or not self.cache:
            return Response(status_code=404)
        try:
            path = await self.cache.get(f"avatar-{tg}", lambda: self.bot.file_url(got["fid"]))
        except Exception:  # noqa: BLE001
            return Response(status_code=404)
        return FileResponse(path, media_type="image/jpeg", headers=head)

    async def post(self, request: Request) -> Response:
        cid, uid = request.path_params["cid"], self._uid(request)
        chat = self._chat(cid)
        if not chat or not self._member(cid, uid):
            return Response(status_code=404)
        b = await request.json()
        text = str(b.get("text", "")).strip()[:MAX_TEXT]
        channel = str(b.get("channel", "general"))
        if not text or channel not in json.loads(chat["channels"]):
            return Response(status_code=400)
        same = self._q("SELECT id FROM chat_messages WHERE chat=? AND tg_id=? AND text=? AND ts>=? ORDER BY id DESC LIMIT 1",
                       (cid, uid, text, int(time.time()) - 3))
        if same:                                       # the same text again within 3 s: a double tap, not a new message
            return JSONResponse({"id": same[0][0], "dup": True})
        msg_id = self._insert(cid, channel, uid, text)
        await self._notify(chat, uid, text, int(time.time()))
        return JSONResponse({"id": msg_id})

    async def delete_message(self, request: Request) -> Response:
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        if not self._member(cid, uid):
            return Response(status_code=404)
        self._q("DELETE FROM chat_messages WHERE id=? AND chat=? AND tg_id=?", (mid, cid, uid))
        self._q("DELETE FROM chat_reactions WHERE msg=? AND chat=? AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE id=?)", (mid, cid, mid))
        self._bump(cid)
        return JSONResponse({"ok": True})

    async def upload(self, request: Request) -> Response:
        """A picture or a file into the chat (kept in Telegram, not on anybody's Drive)."""
        from .files import file_row_from_message
        cid, uid = request.path_params["cid"], self._uid(request)
        chat = self._chat(cid)
        if not chat or not self._member(cid, uid) or not self.bot.enabled:
            return Response(status_code=404)
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > FILE_LIMIT:
                return JSONResponse({"error": "too_large"}, status_code=413)
        if not body:
            return Response(status_code=400)
        name = re.sub(r"[\x00-\x1f/\\]", "_", request.query_params.get("name", "file"))[:120] or "file"
        mime = request.headers.get("content-type", "application/octet-stream")[:100]
        try:
            msg = await self.bot.upload(uid, "drive", name, bytes(body), mime)
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        row = file_row_from_message(msg, uid, "drive", name, mime, "")
        if not row:
            return JSONResponse({"error": "telegram"}, status_code=502)
        channel = request.query_params.get("channel", "general")
        if channel not in json.loads(chat["channels"]):
            channel = "general"
        text = request.query_params.get("caption", "")[:MAX_TEXT]
        voice = request.query_params.get("voice") == "1" and mime.startswith(("audio/", "video/webm"))
        attach = {"t": "voice" if voice else "image" if mime in IMAGE else "file", "name": row["name"], "size": len(body), "mime": mime if voice else row["mime"],
                  "fid": row["tg_file_id"], **({"dur": max(0, min(int(float(request.query_params.get("dur") or 0)), 3600))} if voice else {})}
        msg_id = self._insert(cid, channel, uid, text, attach)
        await self._notify(chat, uid, self._preview(text, json.dumps(attach)), int(time.time()))
        return JSONResponse({"id": msg_id})

    async def share(self, request: Request) -> Response:
        """Send one of your own files (a book, a Drive file) into a chat — Telegram keeps one copy, nothing is uploaded again."""
        uid, b = self._uid(request), await request.json()
        cid = str(b.get("chat", ""))
        chat, f = self._chat(cid), self.db.file(str(b.get("file", "")))
        meta = json.loads((f or {}).get("meta") or "{}")
        if not chat or not self._member(cid, uid) or not f or f["owner"] != uid or meta.get("parts") or meta.get("tg_only"):   # Drive+ files stay with their owner
            return Response(status_code=404)
        attach = {"t": "image" if f["mime"] in IMAGE else "file", "name": f["name"], "size": f["size"], "mime": f["mime"], "fid": f["tg_file_id"],
                  "book": f["kind"] == "books"}
        text = str(b.get("text", ""))[:MAX_TEXT]
        chans = json.loads(chat["channels"])
        channel = b.get("channel") if b.get("channel") in chans else ("general" if "general" in chans else chans[0])
        msg_id = self._insert(cid, channel, uid, text, attach)
        await self._notify(chat, uid, self._preview(text, json.dumps(attach)), int(time.time()))
        return JSONResponse({"ok": True, "id": msg_id})

    def _attachment(self, cid: str, uid: int, mid: int) -> dict | None:
        if not self._member(cid, uid):
            return None
        rows = self._q("SELECT attach FROM chat_messages WHERE id=? AND chat=?", (mid, cid))
        return json.loads(rows[0]["attach"]) if rows and rows[0]["attach"] else None

    async def file(self, request: Request) -> Response:
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        a = self._attachment(cid, uid, mid)
        if not a or not self.cache:
            return Response(status_code=404)
        try:
            path = await self.cache.get(f"chat{mid}", lambda: self.bot.file_url(a["fid"]))
        except Exception:  # noqa: BLE001
            return Response(status_code=502)
        from urllib.parse import quote
        mime = str(a.get("mime") or "").split(";")[0].lower()
        playable = mime.startswith(("video/", "audio/")) and mime != "image/svg+xml"     # watched right in the chat
        inline = (a["t"] in ("image", "voice") or playable) and not request.query_params.get("download")
        return FileResponse(path, media_type=a.get("mime") if inline else "application/octet-stream", headers={
            "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff",
            "content-disposition": f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(a.get('name', 'file'), safe='')}"})

    async def save_attachment(self, request: Request) -> Response:
        """Keep a picture / file from a chat on your own Drive, or add a book to your shelf."""
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        a = self._attachment(cid, uid, mid)
        if not a:
            return Response(status_code=404)
        b = await request.json()
        to = b.get("to", "drive")
        folder = re.sub(r"[\x00-\x1f]", "", str(b.get("folder") or "")).strip("/")[:200] if to != "books" else ""
        row = {"id": secrets.token_urlsafe(9), "owner": uid, "kind": "books" if to == "books" else "drive", "name": a.get("name", "file"),
               "size": a.get("size", 0), "mime": a.get("mime", ""), "folder": folder, "tg_file_id": a["fid"], "meta": "{}"}
        if to == "books":
            if not self._can_use(request, "books") or not self.library or not self.cache:
                return Response(status_code=404)
            self.db.add_file(row)
            try:
                path = await self.cache.get(row["id"], lambda: self.bot.file_url(a["fid"]))
            except Exception:  # noqa: BLE001
                return JSONResponse({"error": "telegram"}, status_code=502)
            return JSONResponse({"ok": True, "book": self.library._start(uid, row["id"], row["name"], path.read_bytes())})
        if not (self._can_use(request, "drive") or self._can_use(request, "chat")):
            return Response(status_code=404)
        self.db.add_file(row)
        return JSONResponse({"ok": True, "id": row["id"]})

    async def send_to_me(self, request: Request) -> Response:
        """The bot sends a picture / file from the chat to your own Telegram (to forward it anywhere)."""
        cid, uid, mid = request.path_params["cid"], self._uid(request), request.path_params["mid"]
        a = self._attachment(cid, uid, mid)
        if not a:
            return Response(status_code=404)
        return JSONResponse({"ok": await self.bot.send_stored(uid, "drive", a["fid"], a.get("name", "file"))})

    # --- notifications and replies from Telegram -------------------------------------------
    async def _notify(self, chat: dict, author: int, text: str, now: int) -> None:
        if not self.bot.enabled:
            return
        dm = chat.get("kind") == "dm"
        rows = self._q("SELECT tg_id FROM chat_members WHERE chat=? AND tg_id!=? AND muted=0" + ("" if dm else " AND notified_at<?"),
                       (chat["id"], author) if dm else (chat["id"], author, now - NOTIFY_EVERY))
        for (tg_id,) in rows:
            user = self.db.get_user(tg_id)
            if not user:
                continue
            self._q("UPDATE chat_members SET notified_at=? WHERE chat=? AND tg_id=?", (now, chat["id"], tg_id))
            lang = i18n.user_lang(user)
            key = "bot.dm_message" if dm else "bot.chat_message"
            sent = await self.bot.notify_user(tg_id, i18n.t(key, lang, chat=esc(chat["name"]), name=esc(self._name(author)), text=esc(text[:600])),
                                         title=self._name(author) if dm else chat["name"], url=f"/#/a/chat/{chat['id']}",
                                         reply_markup=self.bot.open_button(lang))
            if sent:
                self.db.kv_set(f"reply:{tg_id}:{sent}", json.dumps({"t": "chat", "chat": chat["id"]}))

    async def on_reply(self, user: dict, text: str, ref: dict) -> bool:
        """Reply in Telegram to a chat notification -> the message goes into that chat."""
        if ref.get("t") != "chat" or not text:
            return False
        chat = self._chat(ref["chat"])
        if not chat or not self._member(chat["id"], user["tg_id"]):
            return False
        chans = json.loads(chat["channels"])
        self._insert(chat["id"], "general" if "general" in chans else chans[0], user["tg_id"], text[:MAX_TEXT])
        await self._notify(chat, user["tg_id"], text, int(time.time()))
        return True
