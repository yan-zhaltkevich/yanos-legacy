"""Books app API: upload or import a book, it is converted in the background (books.py) and kept in Telegram;
chapters, pictures and the cover are read from a local copy. Shelf entries are documents books/shelf of the user —
the app also writes reading progress, bookmarks and settings there through the documents API. Every file a shelf
entry points to is checked to belong to the signed-in user.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import secrets
import time
from collections import OrderedDict

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import books
from .files import file_row_from_message

log = logging.getLogger("yanos.books")
LIMIT = 20 * 1024 * 1024
PLUS_LIMIT = 500 * 1024 * 1024      # a book that came in through Drive+ (manga volumes are big)
PART = 19 * 1024 * 1024
ONE_FILE = 45 * 1024 * 1024         # a bot sends at most 50 MB in one file; a bigger converted book goes as parts
EXT_RE = re.compile(r"\.(epub|fb2|zip|cbz|txt|text|md|html?|xhtml|pdf)$", re.I)
MIME = {"jpg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp"}


class Library:
    def __init__(self, db, bot, cache, can_use):
        self.db, self.bot, self.cache, self.can_use = db, bot, cache, can_use
        self._json: OrderedDict[str, dict] = OrderedDict()     # a few opened books, parsed
        self._jobs: set[asyncio.Task] = set()
        self._one = asyncio.Semaphore(1)          # one conversion at a time: big books must not take the Pi's memory
        self._busy: dict[int, int] = {}           # books waiting / in conversion per person (at most 3)

    def routes(self, guard) -> list[Route]:
        r = [
            Route("/api/books/upload", self.upload, methods=["POST"]),
            Route("/api/books/import", self.import_file, methods=["POST"]),
            Route("/api/books/{id}/chapter/{n:int}", self.chapter),
            Route("/api/books/{id}/img/{key}", self.image),
            Route("/api/books/{id}/cover", self.cover),
            Route("/api/books/{id}", self.delete, methods=["DELETE"]),
        ]
        return [Route(x.path, guard(x.endpoint), methods=x.methods) for x in r]

    @staticmethod
    def _uid(request: Request) -> int:
        return request.state.user["tg_id"]

    def _shelf(self, uid: int, book_id: str) -> dict | None:
        row = self.db.doc("books", uid, "shelf", book_id)
        return json.loads(row["data"]) if row else None

    def _save(self, uid: int, book_id: str, data: dict) -> None:
        self.db.put_doc("books", uid, "shelf", book_id, json.dumps(data, ensure_ascii=False))

    # --- adding --------------------------------------------------------------------------------
    def busy(self, uid: int) -> bool:
        return self._busy.get(uid, 0) >= 3

    def _start(self, uid: int, orig: str, name: str, data: bytes) -> str:
        book_id = secrets.token_urlsafe(9)
        self._save(uid, book_id, {"title": EXT_RE.sub("", name)[:200], "status": "processing", "orig": orig, "name": name[:200],
                                  "added": int(time.time())})
        task = asyncio.get_running_loop().create_task(self._process(uid, book_id, name, data))
        self._jobs.add(task)
        task.add_done_callback(self._jobs.discard)
        return book_id

    async def _process(self, uid: int, book_id: str, name: str, data: bytes) -> None:
        self._busy[uid] = self._busy.get(uid, 0) + 1
        try:
            async with self._one:
                await self._convert(uid, book_id, name, data)
        finally:
            self._busy[uid] -= 1

    async def _convert(self, uid: int, book_id: str, name: str, data: bytes) -> None:
        try:
            book = await asyncio.to_thread(books.parse, name, data)
            blob = await asyncio.to_thread(books.bundle, book)
            fname = re.sub(r"[^\w .-]", "_", book.title)[:80] + ".yanbook"
            if len(blob) <= ONE_FILE:
                msg = await self.bot.upload(uid, "books", fname, blob, "application/zip")
                row = file_row_from_message(msg, uid, "books", "book.yanbook", "application/zip", ".read", stored=bool(self.bot.storage_chat))
            else:                                         # a big comic: the converted book is kept as parts
                ids = []
                for n in range(0, len(blob), PART):
                    m = await self.bot.upload(uid, "drive", f"{fname}.{n // PART + 1:03d}.part", blob[n:n + PART], "application/octet-stream")
                    ids.append((m.get("document") or {}).get("file_id"))
                if not all(ids):
                    raise books.BookError("telegram")
                row = {"id": secrets.token_urlsafe(9), "owner": uid, "kind": "books", "name": "book.yanbook", "size": len(blob), "mime": "application/zip",
                       "folder": ".read", "tg_file_id": ids[0], "meta": json.dumps({"parts": ids})}
            if not row:
                raise books.BookError("telegram")
            self.db.add_file(row)
            cur = self._shelf(uid, book_id)
            if cur is None:                                   # removed while it was being converted
                self.db.delete_file(row["id"], uid)
                return
            self._save(uid, book_id, {**cur, **book.meta(), "status": "ready", "file": row["id"], "size": len(data)})
        except Exception as e:  # noqa: BLE001
            if not isinstance(e, books.BookError):
                log.exception("book conversion failed")
            cur = self._shelf(uid, book_id)
            if cur is not None:
                self._save(uid, book_id, {**cur, "status": "error", "error": str(e)[:40] if isinstance(e, books.BookError) else "failed"})

    async def upload(self, request: Request) -> Response:
        if not self.can_use(request, "books") or not self.bot.enabled:
            return Response(status_code=404)
        name = re.sub(r"[\x00-\x1f/\\]", "_", request.query_params.get("name", "book"))[:160] or "book"
        if int(request.headers.get("content-length") or 0) > LIMIT:
            return JSONResponse({"error": "too_large"}, status_code=413)
        if self.busy(self._uid(request)):
            return JSONResponse({"error": "busy"}, status_code=429)
        body = bytearray()
        async for chunk in request.stream():
            body += chunk
            if len(body) > LIMIT:
                return JSONResponse({"error": "too_large"}, status_code=413)
        if not body:
            return JSONResponse({"error": "empty"}, status_code=400)
        uid = self._uid(request)
        mime = request.headers.get("content-type", "application/octet-stream")[:100]
        try:                                                # the original file is kept too (download it any time)
            msg = await self.bot.upload(uid, "books", name, bytes(body), mime)
        except Exception as e:  # noqa: BLE001
            return JSONResponse({"error": str(e)[:200]}, status_code=502)
        row = file_row_from_message(msg, uid, "books", name, mime, "", stored=bool(self.bot.storage_chat))
        if not row:
            return JSONResponse({"error": "telegram"}, status_code=502)
        self.db.add_file(row)
        return JSONResponse({"ok": True, "id": self._start(uid, row["id"], name, bytes(body))})

    async def import_file(self, request: Request) -> Response:
        """A book that is already on the user's Drive."""
        if not self.can_use(request, "books"):
            return Response(status_code=404)
        uid = self._uid(request)
        try:
            f = self.db.file(str((await request.json()).get("file", "")))
        except ValueError:
            f = None
        if not f or f["owner"] != uid:
            return Response(status_code=404)
        if self.busy(uid):
            return JSONResponse({"error": "busy"}, status_code=429)
        parts = json.loads(f.get("meta") or "{}").get("parts")
        if f["size"] > (PLUS_LIMIT if parts and self.can_use(request, "storage") else LIMIT):
            return JSONResponse({"error": "too_large"}, status_code=413)
        try:
            path = await self._local(f)
        except Exception:  # noqa: BLE001
            return JSONResponse({"error": "telegram"}, status_code=502)
        return JSONResponse({"ok": True, "id": self._start(uid, f["id"], f["name"], path.read_bytes())})

    # --- reading -------------------------------------------------------------------------------
    async def _bundle(self, request: Request):
        if not self.can_use(request, "books"):
            return None, None
        uid, book_id = self._uid(request), request.path_params["id"]
        shelf = self._shelf(uid, book_id)
        f = self.db.file(str(shelf.get("file", ""))) if shelf else None
        if not f or f["owner"] != uid or f["kind"] != "books":
            return None, None
        try:
            return shelf, await self._local(f)
        except Exception:  # noqa: BLE001
            return shelf, False

    async def _local(self, f: dict):
        """The local copy of a file; one kept as parts (Drive+, big comics) is joined first."""
        parts = json.loads(f.get("meta") or "{}").get("parts")
        if parts:
            async def urls():
                return [await self.bot.file_url(p) for p in parts]
            return await self.cache.get_parts(f["id"], urls)
        return await self.cache.get(f["id"], lambda: self.bot.file_url(f["tg_file_id"]))

    def _book_json(self, key: str, path) -> dict:
        if key in self._json:
            self._json.move_to_end(key)
            return self._json[key]
        data = books.read_bundle(path)
        self._json[key] = data
        while len(self._json) > 4:
            self._json.popitem(last=False)
        return data

    async def chapter(self, request: Request) -> Response:
        shelf, path = await self._bundle(request)
        if path is None:
            return Response(status_code=404)
        if path is False:
            return JSONResponse({"error": "telegram"}, status_code=502)
        data = await asyncio.to_thread(self._book_json, shelf["file"], path)
        n = request.path_params["n"]
        if not 0 <= n < len(data["html"]):
            return Response(status_code=404)
        book_id = request.path_params["id"]
        html = data["html"][n].replace('src="img:', f'src="/api/books/{book_id}/img/')
        return JSONResponse({"n": n, "total": len(data["html"]), "title": data["chapters"][n]["t"], "html": html},
                            headers={"cache-control": "private, max-age=86400"})

    async def _picture(self, request: Request, key: str | None) -> Response:
        shelf, path = await self._bundle(request)
        if not path:
            return Response(status_code=404)
        if key is None:
            key = (await asyncio.to_thread(self._book_json, shelf["file"], path)).get("cover_key") or ""
        img = await asyncio.to_thread(books.bundle_image, path, key)
        if img is None:
            return Response(status_code=404)
        return Response(img, media_type=MIME.get(key.rsplit(".", 1)[-1], "application/octet-stream"),
                        headers={"cache-control": "private, max-age=2592000", "x-content-type-options": "nosniff"})

    async def image(self, request: Request) -> Response:
        return await self._picture(request, request.path_params["key"])

    async def cover(self, request: Request) -> Response:
        return await self._picture(request, None)

    async def delete(self, request: Request) -> Response:
        if not self.can_use(request, "books"):
            return Response(status_code=404)
        uid, book_id = self._uid(request), request.path_params["id"]
        shelf = self._shelf(uid, book_id)
        if shelf is None:
            return Response(status_code=404)
        for key in ("file", "orig"):
            f = self.db.file(str(shelf.get(key, "")))
            if f and f["owner"] == uid and f["kind"] == "books":    # a book imported from Drive stays on Drive
                self.db.delete_file(f["id"], uid)
                self.cache.drop(f["id"])
                self._json.pop(f["id"], None)
        self.db.delete_doc("books", uid, "shelf", book_id)
        return JSONResponse({"ok": True})
