"""Shared albums (Gallery): one person makes an album and invites people they share a chat with. Nobody is added
without saying yes; members add photos and videos from their own Gallery and see everyone's.

A photo is not copied: the album keeps a link to the member's own file, and the file is served to the album members
only while it is in the album and the member who added it is still in. Leaving an album takes your photos with you.
"""
from __future__ import annotations

import re
import secrets
import time

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import i18n
from .fmt import esc

MAX_MEMBERS = 30
MAX_ITEMS = 2000
MAX_ALBUMS = 50                       # albums one person may own


def _clean(name) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f]", "", str(name or ""))).strip()[:60]


class Albums:
    def __init__(self, db, bot, chat, can_use):
        self.db, self.bot, self.chat, self.can_use = db, bot, chat, can_use

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/albums", self.mine), Route("/api/albums", self.create, methods=["POST"]),
            Route("/api/albums/{id}", self.one), Route("/api/albums/{id}", self.rename, methods=["PATCH"]),
            Route("/api/albums/{id}", self.remove, methods=["DELETE"]),
            Route("/api/albums/{id}/answer", self.answer, methods=["POST"]),
            Route("/api/albums/{id}/members", self.invite, methods=["POST"]),
            Route("/api/albums/{id}/members/{tg:int}", self.drop_member, methods=["DELETE"]),
            Route("/api/albums/{id}/items", self.add_items, methods=["POST"]),
            Route("/api/albums/{id}/items/{fid}", self.drop_item, methods=["DELETE"]),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    def _q(self, sql, args=()):
        return self.db._q(sql, args)

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _album(self, aid: str) -> dict | None:
        rows = self._q("SELECT * FROM shared_albums WHERE id=?", (aid,))
        return dict(rows[0]) if rows else None

    def _status(self, aid: str, uid: int) -> str | None:
        rows = self._q("SELECT status FROM shared_album_members WHERE album=? AND tg_id=?", (aid, uid))
        return rows[0]["status"] if rows else None

    def can_see(self, uid: int, file_id: str) -> bool:
        """May uid open this file because it is in an album where both are members?"""
        return bool(self._q(
            "SELECT 1 FROM shared_album_items i JOIN shared_album_members a ON a.album=i.album AND a.tg_id=? AND a.status='in' "
            "JOIN shared_album_members b ON b.album=i.album AND b.tg_id=i.by AND b.status='in' WHERE i.file_id=? LIMIT 1", (uid, file_id)))

    def file_gone(self, file_id: str) -> None:
        self._q("DELETE FROM shared_album_items WHERE file_id=?", (file_id,))

    async def _tell(self, tg: int, key: str, **kw) -> None:
        user = self.db.get_user(tg)
        if not user or not self.bot.enabled:
            return
        lang = i18n.user_lang(user)
        await self.bot.notify_user(tg, i18n.t(key, lang, **{k: esc(str(v)) for k, v in kw.items()}), title=str(kw.get("album", ""))[:60],
                                   url="/#/a/gallery/albums", reply_markup=self.bot.open_button(lang))

    def _card(self, a: dict, uid: int) -> dict:
        n = self._q("SELECT COUNT(*) AS n FROM shared_album_items i JOIN files f ON f.id=i.file_id WHERE i.album=?", (a["id"],))[0]["n"]
        cover = self._q("SELECT i.file_id, f.mime, f.name, f.size, f.meta FROM shared_album_items i JOIN files f ON f.id=i.file_id "
                        "WHERE i.album=? ORDER BY (i.file_id=?) DESC, i.at DESC LIMIT 1", (a["id"], a.get("cover") or ""))
        people = self._q("SELECT COUNT(*) AS n FROM shared_album_members WHERE album=? AND status='in'", (a["id"],))[0]["n"]
        return {"id": a["id"], "name": a["name"], "owner": a["owner"], "owner_name": self.chat._name(a["owner"]), "mine": a["owner"] == uid,
                "n": n, "people": people, "cover": dict(cover[0]) | {"id": cover[0]["file_id"]} if cover else None}

    # --- lists ------------------------------------------------------------------------------
    async def mine(self, request: Request) -> Response:
        uid = self._uid(request)
        if not self.can_use(request, "gallery"):
            return Response(status_code=404)
        rows = self._q("SELECT a.*, m.status, m.by AS invited_by FROM shared_albums a JOIN shared_album_members m ON m.album=a.id "
                       "WHERE m.tg_id=? ORDER BY a.updated_at DESC", (uid,))
        albums = [self._card(dict(r), uid) for r in rows if r["status"] == "in"]
        invites = [{"id": r["id"], "name": r["name"], "from": self.chat._name(r["invited_by"])} for r in rows if r["status"] == "invited"]
        return JSONResponse({"albums": albums, "invites": invites})

    async def create(self, request: Request) -> Response:
        uid = self._uid(request)
        name = _clean((await request.json()).get("name"))
        if not self.can_use(request, "gallery") or not name:
            return Response(status_code=404 if name else 400)
        if self._q("SELECT COUNT(*) AS n FROM shared_albums WHERE owner=?", (uid,))[0]["n"] >= MAX_ALBUMS:
            return JSONResponse({"error": "limit"}, status_code=400)
        aid, now = secrets.token_urlsafe(9), int(time.time())
        self._q("INSERT INTO shared_albums(id, owner, name, cover, created_at, updated_at) VALUES (?,?,?,?,?,?)", (aid, uid, name, "", now, now))
        self._q("INSERT INTO shared_album_members(album, tg_id, status, by, at) VALUES (?,?, 'in', ?,?)", (aid, uid, uid, now))
        return JSONResponse({"id": aid})

    async def one(self, request: Request) -> Response:
        uid, aid = self._uid(request), request.path_params["id"]
        a = self._album(aid)
        if not a or self._status(aid, uid) != "in" or not self.can_use(request, "gallery"):
            return Response(status_code=404)
        members = [{"tg_id": r["tg_id"], "name": self.chat._name(r["tg_id"]), "status": r["status"], "owner": r["tg_id"] == a["owner"]}
                   for r in self._q("SELECT tg_id, status FROM shared_album_members WHERE album=? ORDER BY at", (aid,))]
        inside = {m["tg_id"] for m in members if m["status"] == "in"}
        items = [{"id": r["id"], "name": r["name"], "mime": r["mime"], "size": r["size"], "meta": r["meta"], "created_at": r["created_at"],
                  "by": r["by"], "by_name": self.chat._name(r["by"]), "added": r["at"]}
                 for r in self._q("SELECT f.id, f.name, f.mime, f.size, f.meta, f.created_at, i.by, i.at FROM shared_album_items i "
                                  "JOIN files f ON f.id=i.file_id WHERE i.album=? ORDER BY i.at DESC", (aid,)) if r["by"] in inside]
        return JSONResponse({**self._card(a, uid), "members": members, "items": items})

    # --- the owner ---------------------------------------------------------------------------
    async def rename(self, request: Request) -> Response:
        uid, aid = self._uid(request), request.path_params["id"]
        a, b = self._album(aid), await request.json()
        if not a or a["owner"] != uid:
            return Response(status_code=404)
        name = _clean(b.get("name")) or a["name"]
        cover = str(b.get("cover", a["cover"]) or "")[:40]
        self._q("UPDATE shared_albums SET name=?, cover=?, updated_at=? WHERE id=?", (name, cover, int(time.time()), aid))
        return JSONResponse({"ok": True})

    async def remove(self, request: Request) -> Response:
        uid, aid = self._uid(request), request.path_params["id"]
        a = self._album(aid)
        if not a or a["owner"] != uid:
            return Response(status_code=404)
        for t in ("shared_album_items", "shared_album_members"):
            self._q(f"DELETE FROM {t} WHERE album=?", (aid,))
        self._q("DELETE FROM shared_albums WHERE id=?", (aid,))
        return JSONResponse({"ok": True})

    async def invite(self, request: Request) -> Response:
        """Any member may invite people they share a chat with; they join only after saying yes."""
        uid, aid = self._uid(request), request.path_params["id"]
        a = self._album(aid)
        if not a or self._status(aid, uid) != "in":
            return Response(status_code=404)
        have = {r["tg_id"] for r in self._q("SELECT tg_id FROM shared_album_members WHERE album=?", (aid,))}
        sent = 0
        for g in ((await request.json()).get("people") or [])[:MAX_MEMBERS]:
            if not str(g).isdigit() or int(g) in have or len(have) >= MAX_MEMBERS:
                continue
            g = int(g)
            if not self.chat.together(uid, g) or not (self.db.can_use("gallery", g) or self.db.entitled(g, "gallery")):
                continue
            self._q("INSERT INTO shared_album_members(album, tg_id, status, by, at) VALUES (?,?, 'invited', ?,?)", (aid, g, uid, int(time.time())))
            have.add(g)
            sent += 1
            await self._tell(g, "bot.album_invite", name=self.chat._name(uid), album=a["name"])
            if getattr(self, "notify", None):
                self.notify(g, "album_invite", {"name": self.chat._name(uid), "album": a["name"]}, "/#/a/gallery/albums")
        return JSONResponse({"ok": True, "sent": sent})

    async def drop_member(self, request: Request) -> Response:
        """The owner removes someone, or someone leaves (their photos leave with them)."""
        uid, aid, tg = self._uid(request), request.path_params["id"], request.path_params["tg"]
        a = self._album(aid)
        if not a or tg == a["owner"] or (uid != tg and a["owner"] != uid) or self._status(aid, uid) is None:
            return Response(status_code=404)
        self._q("DELETE FROM shared_album_members WHERE album=? AND tg_id=?", (aid, tg))
        self._q("DELETE FROM shared_album_items WHERE album=? AND by=?", (aid, tg))
        return JSONResponse({"ok": True})

    # --- a guest -----------------------------------------------------------------------------
    async def answer(self, request: Request) -> Response:
        uid, aid = self._uid(request), request.path_params["id"]
        a = self._album(aid)
        if not a or self._status(aid, uid) != "invited":
            return Response(status_code=404)
        if (await request.json()).get("yes"):
            self._q("UPDATE shared_album_members SET status='in', at=? WHERE album=? AND tg_id=?", (int(time.time()), aid, uid))
            await self._tell(a["owner"], "bot.album_joined", name=self.chat._name(uid), album=a["name"])
        else:
            self._q("DELETE FROM shared_album_members WHERE album=? AND tg_id=?", (aid, uid))
        return JSONResponse({"ok": True})

    # --- photos ------------------------------------------------------------------------------
    async def add_items(self, request: Request) -> Response:
        """Add my own photos / videos (by file id) to the album."""
        uid, aid = self._uid(request), request.path_params["id"]
        a = self._album(aid)
        if not a or self._status(aid, uid) != "in":
            return Response(status_code=404)
        n = self._q("SELECT COUNT(*) AS n FROM shared_album_items WHERE album=?", (aid,))[0]["n"]
        added, now = 0, int(time.time())
        for fid in ((await request.json()).get("ids") or [])[:500]:
            f = self.db.file(str(fid))
            if not f or f["owner"] != uid or not str(f["mime"] or "").startswith(("image/", "video/")) or n >= MAX_ITEMS:
                continue
            self._q("INSERT OR IGNORE INTO shared_album_items(album, file_id, by, at) VALUES (?,?,?,?)", (aid, f["id"], uid, now))
            added += 1
            n += 1
        if added:
            self._q("UPDATE shared_albums SET updated_at=? WHERE id=?", (now, aid))
        return JSONResponse({"ok": True, "added": added})

    async def drop_item(self, request: Request) -> Response:
        """Take a photo out of the album (who added it, or the owner). The file itself stays on its owner's Drive."""
        uid, aid, fid = self._uid(request), request.path_params["id"], request.path_params["fid"]
        a = self._album(aid)
        rows = self._q("SELECT by FROM shared_album_items WHERE album=? AND file_id=?", (aid, fid))
        if not a or not rows or (rows[0]["by"] != uid and a["owner"] != uid):
            return Response(status_code=404)
        self._q("DELETE FROM shared_album_items WHERE album=? AND file_id=?", (aid, fid))
        return JSONResponse({"ok": True})
