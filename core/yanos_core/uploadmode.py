"""Drive+: upload mode in the bot. /upload (or the button in YanOS) -> choose a folder (go into subfolders, or make a new
one by sending its name) -> for 5 minutes every file sent
or forwarded to the bot goes into that folder; the chat is tidied up afterwards and the bot says what was saved.

Files over 20 MB can not be downloaded by a bot (Telegram's limit), so they are kept as "in Telegram only":
YanOS lists them and sends them back to your Telegram on request, but can not open them in the browser.
"""
from __future__ import annotations

import json
import secrets
import time

from . import i18n
from .files import file_row_from_incoming
from .fmt import esc

WINDOW = 5 * 60
EXTEND = 60
BOT_LIMIT = 20 * 1024 * 1024
SYSTEM = (("", "um.inbox", "drive"), ("Photos", "drive.f_photos", "drive"), ("Videos", "drive.f_videos", "drive"),
          ("Clips", "drive.f_clips", "drive"), ("", "app.music.title", "music"))


class UploadMode:
    def __init__(self, bot, db):
        self.bot, self.db = bot, db
        self.sessions: dict[int, dict] = {}

    def allowed(self, uid: int) -> bool:
        return uid == self.bot.cfg.owner_id or self.db.can_use("storage", uid) or self.db.entitled(uid, "storage")

    def _paths(self, uid: int) -> set[str]:
        paths = {json.loads(r["data"]).get("path", "") for r in self.db.docs("drive", uid, "folders")}
        paths |= {f["folder"] for f in self.db.files(uid, "drive") if f["folder"]}
        out = set()
        for p in paths:                                   # "a/b/c" also means "a" and "a/b"
            parts = [x for x in p.split("/") if x]
            out |= {"/".join(parts[:i]) for i in range(1, len(parts) + 1)}
        return out

    def _children(self, uid: int, path: str) -> list[str]:
        """The folders right inside `path` ("" = the top), by name."""
        depth = len(path.split("/")) if path else 0
        kids = {p for p in self._paths(uid) if len(p.split("/")) == depth + 1 and (not path or p.startswith(path + "/"))}
        if not path:
            kids -= {"Photos", "Videos", "Clips", "Mail", "Store"}
        return sorted(kids, key=str.lower)[:24]

    def _menu(self, uid: int, lang: str, path: str) -> tuple[str, dict]:
        """The "where to" message for one level: at the top the usual places and your folders; inside a folder
        "upload here", its subfolders, "new folder" and "back". A folder with subfolders opens, one without is chosen."""
        if not path:
            opts = [[folder, i18n.t(label, lang), kind, "pick"] for folder, label, kind in SYSTEM
                    if kind != "music" or self.db.can_use("music", uid) or uid == self.bot.cfg.owner_id]
        else:
            opts = [[path, "⤓ " + i18n.t("um.here", lang), "drive", "pick"]]
        for p in self._children(uid, path):
            has_kids = bool(self._children(uid, p))
            opts.append([p, ("▸ " if has_kids else "") + p.split("/")[-1], "drive", "open" if has_kids else "pick"])
        self.db.kv_set(f"umopts:{uid}", json.dumps({"path": path, "opts": opts}, ensure_ascii=False))
        rows = [[{"text": o[1], "callback_data": f"um:{i}"} for i, o in enumerate(opts[k:k + 2], start=k)] for k in range(0, len(opts), 2)]
        rows.append([{"text": "+ " + i18n.t("um.new", lang), "callback_data": "um:new"}])
        rows.append(([{"text": "← " + i18n.t("um.back", lang), "callback_data": "um:up"}] if path else [])
                    + [{"text": i18n.t("um.cancel", lang), "callback_data": "um:x"}])
        text = i18n.t("um.where", lang) + (f"\n📁 <b>{esc(path)}</b>" if path else "")
        return text, {"inline_keyboard": rows}

    async def start(self, user: dict) -> None:
        uid, lang = user["tg_id"], i18n.user_lang(user)
        if not self.allowed(uid):
            await self.bot.send(uid, i18n.t("um.need_plus", lang), reply_markup=self.bot.open_button(lang))
            return
        text, kb = self._menu(uid, lang, "")
        sent = await self.bot.send_get(uid, text, reply_markup=kb)
        self.sessions[uid] = {"pending": True, "msgs": [sent] if sent else [], "until": time.time() + WINDOW, "menu": sent}

    async def _redraw(self, uid: int, lang: str, path: str, message: dict | None) -> None:
        text, kb = self._menu(uid, lang, path)
        try:
            await self.bot.api("editMessageText", chat_id=uid, message_id=message["message_id"], parse_mode="HTML", text=text, reply_markup=kb)
        except Exception:  # noqa: BLE001
            pass

    def naming(self, uid: int) -> bool:
        """True while the bot waits for the name of a new folder."""
        s = self.sessions.get(uid)
        return bool(s and s.get("naming") is not None and time.time() < s["until"])

    async def new_folder(self, user: dict, msg: dict) -> None:
        """The name of a new folder arrived: make it inside the folder being looked at and upload into it."""
        uid, lang = user["tg_id"], i18n.user_lang(user)
        s = self.sessions[uid]
        name = " ".join(str(msg.get("text") or "").replace("/", " ").split())[:60].strip(". ")
        s["msgs"].append(msg.get("message_id"))
        if not name:
            await self.bot.send(uid, i18n.t("um.name_bad", lang))
            return
        path = (s["naming"] + "/" if s["naming"] else "") + name
        s["naming"] = None
        if path not in self._paths(uid):
            self.db.put_doc("drive", uid, "folders", secrets.token_hex(8), json.dumps({"path": path}, ensure_ascii=False))
        s.update(pending=False, folder=path, label=path, kind="drive", until=time.time() + WINDOW, count=0, size=0, big=0)
        sent = await self.bot.send_get(uid, i18n.t("um.on", lang, folder=esc(path), minutes=str(WINDOW // 60)),
                                       reply_markup={"inline_keyboard": [[{"text": i18n.t("um.stop", lang), "callback_data": "um:stop"}]]})
        if sent:
            s["msgs"].append(sent)

    async def choose(self, uid: int, data: str, message: dict | None) -> str | None:
        """A button of the "where to" message. Returns the new text of that message."""
        user = self.db.get_user(uid)
        lang = i18n.user_lang(user)
        if data == "um:x":
            self.sessions.pop(uid, None)
            return i18n.t("um.cancelled", lang)
        if data == "um:stop":
            await self.finish(uid)
            return None
        state = json.loads(self.db.kv_get(f"umopts:{uid}") or "{}")
        if isinstance(state, list):                       # a menu sent before this version
            state = {"path": "", "opts": [o + ["pick"] for o in state]}
        here = state.get("path", "")
        s = self.sessions.get(uid) or {"msgs": [], "pending": True, "until": time.time() + WINDOW}
        self.sessions[uid] = s
        if data == "um:up":
            await self._redraw(uid, lang, "/".join(here.split("/")[:-1]), message)
            return None
        if data == "um:new":
            s.update(naming=here, until=time.time() + WINDOW)
            try:
                await self.bot.api("editMessageText", chat_id=uid, message_id=message["message_id"], parse_mode="HTML",
                                   text=i18n.t("um.name_ask", lang, folder=esc(here or i18n.t("um.top", lang))),
                                   reply_markup={"inline_keyboard": [[{"text": i18n.t("um.cancel", lang), "callback_data": "um:x"}]]})
            except Exception:  # noqa: BLE001
                pass
            return None
        try:
            folder, label, kind, act = state["opts"][int(data[3:])]
        except (ValueError, IndexError, KeyError):
            return None
        if act == "open":
            await self._redraw(uid, lang, folder, message)
            return None
        if message and message.get("message_id") not in s["msgs"]:
            s["msgs"].append(message.get("message_id"))
        label = folder if kind == "drive" and folder else label.lstrip("⤓ ")
        s.update(pending=False, naming=None, folder=folder, label=label, kind=kind, until=time.time() + WINDOW, count=0, size=0, big=0)
        self.sessions[uid] = s
        try:
            await self.bot.api("editMessageText", chat_id=uid, message_id=message["message_id"], parse_mode="HTML",
                               text=i18n.t("um.on", lang, folder=esc(label), minutes=str(WINDOW // 60)),
                               reply_markup={"inline_keyboard": [[{"text": i18n.t("um.stop", lang), "callback_data": "um:stop"}]]})
        except Exception:  # noqa: BLE001
            pass
        return None

    async def take(self, user: dict, msg: dict) -> bool:
        """A file arrived: during upload mode it goes into the chosen folder. False = not in upload mode."""
        uid = user["tg_id"]
        s = self.sessions.get(uid)
        if not s or s.get("pending"):
            return False
        if time.time() > s["until"]:
            await self.finish(uid)
            return False
        row = file_row_from_incoming(msg, uid)
        if not row:
            return False
        if s["kind"] == "music" and row["kind"] != "music":
            row["kind"] = "drive"
        elif s["kind"] == "drive":
            row["kind"] = "drive"
        row["folder"] = s["folder"]
        meta = json.loads(row["meta"])
        if row["size"] > BOT_LIMIT:
            meta["tg_only"] = 1                                     # the bot can not download it: kept in Telegram only
            s["big"] += 1
        if self.bot.storage_chat:
            try:
                await self.bot.api("copyMessage", chat_id=self.bot.storage_chat, from_chat_id=uid, message_id=msg["message_id"], disable_notification=True)
                meta["s"] = 1
            except Exception:  # noqa: BLE001
                pass
        row["meta"] = json.dumps(meta, ensure_ascii=False)
        self.db.add_file(row)
        s["msgs"].append(msg.get("message_id"))
        s["count"] += 1
        s["size"] += row["size"]
        s["until"] = max(s["until"], time.time() + EXTEND)
        return True

    async def finish(self, uid: int) -> None:
        s = self.sessions.pop(uid, None)
        if not s:
            return
        await self.bot.clean_chat(uid, [m for m in s.get("msgs", []) if m])
        if s.get("pending"):
            return
        user = self.db.get_user(uid)
        lang = i18n.user_lang(user)
        text = i18n.t("um.done", lang, n=str(s["count"]), folder=esc(s.get("label", ""))) if s["count"] else i18n.t("um.nothing", lang)
        if s.get("big"):
            text += "\n" + i18n.t("um.big", lang, n=str(s["big"]))
        await self.bot.send(uid, text, reply_markup=self.bot.open_button(lang))

    async def tick(self) -> None:
        for uid in [u for u, s in self.sessions.items() if time.time() > s["until"]]:
            await self.finish(uid)

    async def run(self) -> None:
        import asyncio
        while True:
            await asyncio.sleep(15)
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                pass
