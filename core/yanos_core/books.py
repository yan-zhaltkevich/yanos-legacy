"""Books: EPUB, FB2 (also zipped), TXT, HTML and PDF turned into one reading format for the Books app.

parse(name, data) -> Book with chapters of clean, simple HTML (an allow-list of tags, no attributes except image
sources and table spans), the images of the book and its cover. bundle()/unbundle() pack it into a zip that is
kept in Telegram like any file. PDF keeps only its text (no layout). DRM-protected books cannot be read.
"""
from __future__ import annotations

import base64
import html
import io
import json
import posixpath
import re
import zipfile
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import unquote
from xml.etree import ElementTree as ET

MAX_CHAPTERS = 600
IMAGES_TOTAL = 160 * 1024 * 1024        # all pictures of one book together, after unpacking
MAX_IMAGES = 3000
IMAGE_LIMIT = 8 * 1024 * 1024
PAGES_PER_PART = 40           # a comic / manga without folders is cut into parts of this many pages
IMG_EXT = (".jpg", ".jpeg", ".png", ".webp", ".gif")
TEXT_CHUNK = 40_000            # TXT / PDF without chapters are cut into parts of about this many characters
IMG_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg"}


class BookError(Exception):
    pass


@dataclass
class Book:
    title: str = ""
    author: str = ""
    lang: str = ""
    format: str = ""
    chapters: list[dict] = field(default_factory=list)       # {"title", "html"}
    images: dict[str, bytes] = field(default_factory=dict)    # "3.jpg" -> bytes (referenced as src="img:3.jpg")
    cover: str = ""                                           # a key of images
    image_bytes: int = 0                                      # pictures kept so far (a cap protects the memory)

    def add_image(self, data: bytes, mime: str) -> str | None:
        ext = IMG_TYPES.get(mime) or {"jpeg": "jpg", "jpg": "jpg", "png": "png", "gif": "gif", "webp": "webp"}.get(mime.lower())
        if not ext or not data or len(data) > IMAGE_LIMIT or len(self.images) >= MAX_IMAGES or ext == "svg":
            return None
        if self.image_bytes + len(data) > IMAGES_TOTAL:
            raise BookError("too_large")
        self.image_bytes += len(data)
        key = f"{len(self.images) + 1}.{ext}"
        self.images[key] = data
        return key

    def meta(self) -> dict:
        size = (lambda h: h.count("<img")) if self.format == "comic" else (lambda h: len(_text(h)))   # comics: pages, books: letters
        return {"title": self.title[:300], "author": self.author[:200], "lang": self.lang[:10], "format": self.format,
                "cover": bool(self.cover), "chapters": [{"t": c["title"][:200], "n": size(c["html"])} for c in self.chapters]}


# ---------------------------------------------------------------------------------------------------------- HTML
BLOCK = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "ul", "ol", "li", "dl", "dt", "dd",
         "table", "thead", "tbody", "tfoot", "tr", "td", "th", "figure", "figcaption", "hr", "br"}
INLINE = {"em", "i", "strong", "b", "u", "s", "sub", "sup", "small", "code", "span", "a", "img", "q", "cite", "mark"}
RENAME = {"section": "div", "article": "div", "aside": "div", "header": "div", "footer": "div", "main": "div", "nav": "div",
          "center": "div", "big": "span", "font": "span", "strike": "s", "del": "s", "ins": "u", "tt": "code", "var": "i",
          "dfn": "i", "abbr": "span", "kbd": "code", "samp": "code", "address": "p"}
DROP = {"script", "style", "head", "title", "iframe", "object", "embed", "noscript", "form", "button", "select", "textarea",
        "svg", "math", "video", "audio", "canvas", "template", "map"}
VOID = {"br", "hr", "img"}


class _Clean(HTMLParser):
    """Allow-list sanitizer. img src is resolved by `image(src) -> key | None`."""

    def __init__(self, image):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.stack: list[str] = []
        self.skip = 0
        self.image = image
        self.heading = ""
        self._in_h = 0

    def handle_starttag(self, tag, attrs):
        tag = RENAME.get(tag, tag)
        if tag in DROP:
            if tag not in VOID:
                self.skip += 1
            return
        if self.skip or tag not in BLOCK | INLINE:
            return
        a = dict(attrs)
        if tag == "img":
            key = self.image(a.get("src") or a.get("xlink:href") or "")
            if key:
                self.out.append(f'<img src="img:{key}" alt="{html.escape(a.get("alt") or "", quote=True)[:200]}">')
            return
        if tag in ("br", "hr"):
            self.out.append(f"<{tag}>")
            return
        if tag == "a" or tag == "span":
            self.stack.append(tag)
            return
        extra = "".join(f' {k}="{int(v)}"' for k, v in a.items() if k in ("colspan", "rowspan") and str(v).isdigit() and 0 < int(v) < 50)
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._in_h += 1
        self.out.append(f"<{tag}{extra}>")
        self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if RENAME.get(tag, tag) not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = RENAME.get(tag, tag)
        if tag in DROP:
            if tag not in VOID:
                self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag in VOID or tag not in self.stack:
            return
        while self.stack:
            t = self.stack.pop()
            if t in ("h1", "h2", "h3", "h4", "h5", "h6"):
                self._in_h -= 1
            if t not in ("a", "span"):
                self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if self.skip:
            return
        if self._in_h and len(self.heading) < 200:
            self.heading += data
        self.out.append(html.escape(data, quote=False))

    def result(self) -> str:
        while self.stack:
            t = self.stack.pop()
            if t not in ("a", "span"):
                self.out.append(f"</{t}>")
        s = "".join(self.out)
        s = re.sub(r"<(p|div|span|em|i|b|strong)>\s*</\1>", "", s)
        return re.sub(r"\n{3,}", "\n\n", s).strip()


def clean_html(markup: str, image=lambda src: None) -> tuple[str, str]:
    """(clean html, text of the first heading)."""
    body = re.search(r"<body[^>]*>(.*)</body>", markup, re.S | re.I)
    p = _Clean(image)
    p.feed(body.group(1) if body else markup)
    p.close()
    return p.result(), re.sub(r"\s+", " ", p.heading).strip()


def _text(markup: str) -> str:
    return re.sub(r"<[^>]+>", "", markup)


def _paras(text: str) -> str:
    return "".join(f"<p>{html.escape(p.strip(), quote=False)}</p>" for p in text if p.strip())


# ---------------------------------------------------------------------------------------------------------- EPUB
def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _find(el, name):
    return [x for x in el.iter() if _local(x.tag) == name]


def parse_epub(z: zipfile.ZipFile) -> Book:
    names = set(z.namelist())
    if "META-INF/encryption.xml" in names:
        enc = z.read("META-INF/encryption.xml").decode("utf-8", "replace")
        if "font" not in enc.lower() or enc.count("<EncryptedData") > enc.lower().count("font"):
            raise BookError("drm")
    try:
        container = ET.fromstring(z.read("META-INF/container.xml"))
        opf_path = next(x.get("full-path") for x in _find(container, "rootfile"))
    except (KeyError, StopIteration, ET.ParseError):
        opf_path = next((n for n in names if n.endswith(".opf")), None)
    if not opf_path or opf_path not in names:
        raise BookError("bad_epub")
    base = posixpath.dirname(opf_path)
    opf = ET.fromstring(z.read(opf_path))
    b = Book(format="epub")
    meta = {}
    for el in opf.iter():
        n = _local(el.tag)
        if n in ("title", "creator", "language") and el.text and n not in meta:
            meta[n] = el.text.strip()
    b.title, b.author, b.lang = meta.get("title", ""), meta.get("creator", ""), meta.get("language", "")
    manifest = {}
    for it in _find(opf, "item"):
        href = posixpath.normpath(posixpath.join(base, unquote(it.get("href", ""))))
        manifest[it.get("id")] = {"href": href, "type": it.get("media-type", ""), "props": it.get("properties", "")}
    images: dict[str, str] = {}

    def image(path: str) -> str | None:
        if path in images:
            return images[path]
        if path not in names:
            return None
        mime = next((m["type"] for m in manifest.values() if m["href"] == path), "") or \
            {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp"}.get(path.rsplit(".", 1)[-1].lower(), "")
        images[path] = b.add_image(z.read(path), mime) or ""
        return images[path] or None

    # cover: EPUB3 property, EPUB2 <meta name="cover">, or an image called "cover"
    cover_id = next((x.get("content") for x in _find(opf, "meta") if x.get("name") == "cover"), None)
    cover = next((m for m in manifest.values() if "cover-image" in m["props"]), None) or manifest.get(cover_id) or \
        next((m for i, m in manifest.items() if "cover" in (i or "").lower() and m["type"].startswith("image/")), None)
    if cover and cover["type"].startswith("image/"):
        b.cover = image(cover["href"]) or ""
    # table of contents: EPUB3 nav or EPUB2 NCX -> href -> title
    toc: dict[str, str] = {}
    nav = next((m for m in manifest.values() if "nav" in m["props"].split()), None)
    ncx = next((m for m in manifest.values() if m["type"] == "application/x-dtbncx+xml"), None)
    try:
        if nav and nav["href"] in names:
            for a in re.finditer(r'<a[^>]+href="([^"#]*)[^"]*"[^>]*>(.*?)</a>', z.read(nav["href"]).decode("utf-8", "replace"), re.S):
                href = posixpath.normpath(posixpath.join(posixpath.dirname(nav["href"]), unquote(a.group(1))))
                toc.setdefault(href, html.unescape(re.sub(r"<[^>]+>|\s+", " ", a.group(2))).strip())
        elif ncx and ncx["href"] in names:
            for pt in _find(ET.fromstring(z.read(ncx["href"])), "navPoint"):
                label = next((t.text for t in _find(pt, "text") if t.text), "")
                src = next((c.get("src") for c in _find(pt, "content")), "")
                href = posixpath.normpath(posixpath.join(posixpath.dirname(ncx["href"]), unquote(src.split("#")[0])))
                toc.setdefault(href, label.strip())
    except (ET.ParseError, KeyError):
        pass
    for ref in _find(opf, "itemref"):
        m = manifest.get(ref.get("idref"))
        if not m or m["href"] not in names or "html" not in m["type"]:
            continue
        here = posixpath.dirname(m["href"])
        raw = z.read(m["href"]).decode("utf-8", "replace")
        body, heading = clean_html(raw, lambda src, here=here: image(posixpath.normpath(posixpath.join(here, unquote(src.split("#")[0])))))
        if not _text(body).strip() and "<img" not in body:
            continue
        if not _text(body).strip() and b.cover and body.count("<img") == 1 and not b.chapters:
            continue                                     # a page that only shows the cover
        b.chapters.append({"title": toc.get(m["href"]) or heading or "", "html": body})
        if len(b.chapters) >= MAX_CHAPTERS:
            break
    if not b.chapters:
        raise BookError("empty")
    return b


# ---------------------------------------------------------------------------------------------------------- FB2
FB_INLINE = {"emphasis": "em", "strong": "strong", "strikethrough": "s", "sub": "sub", "sup": "sup", "code": "code", "style": "span"}


def parse_fb2(data: bytes) -> Book:
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        m = re.search(rb'encoding="([^"]+)"', data[:200])
        try:
            text = data.decode(m.group(1).decode() if m else "utf-8")
        except (LookupError, UnicodeDecodeError):
            text = data.decode("cp1251", "replace")
        try:
            root = ET.fromstring(re.sub(r"^<\?xml[^>]*\?>", "", text.strip()))
        except ET.ParseError as e:
            raise BookError("bad_fb2") from e
    b = Book(format="fb2")
    binaries = {x.get("id"): x for x in root if _local(x.tag) == "binary"}
    keys: dict[str, str] = {}

    def image(el) -> str:
        ref = next((v for k, v in el.attrib.items() if k.endswith("href")), "").lstrip("#")
        if ref not in keys:
            bin_el = binaries.get(ref)
            try:
                keys[ref] = b.add_image(base64.b64decode(bin_el.text or ""), bin_el.get("content-type", "")) or "" if bin_el is not None else ""
            except ValueError:
                keys[ref] = ""
        return keys[ref]

    desc = next((x for x in root if _local(x.tag) == "description"), None)
    info = next((x for x in desc.iter() if _local(x.tag) == "title-info"), None) if desc is not None else None
    if info is not None:
        for el in info:
            n = _local(el.tag)
            if n == "book-title" and el.text:
                b.title = el.text.strip()
            elif n == "author" and not b.author:
                b.author = " ".join((x.text or "").strip() for x in el if _local(x.tag) in ("first-name", "middle-name", "last-name") and x.text).strip()
            elif n == "lang" and el.text:
                b.lang = el.text.strip()
            elif n == "coverpage":
                img = next((x for x in el.iter() if _local(x.tag) == "image"), None)
                if img is not None:
                    b.cover = image(img)

    def inline(el) -> str:
        out = html.escape(el.text or "", quote=False)
        for c in el:
            n = _local(c.tag)
            if n == "image":
                k = image(c)
                out += f'<img src="img:{k}" alt="">' if k else ""
            elif n == "a":
                out += inline(c) if (c.get("type") != "note") else f"<sup>{inline(c)}</sup>"
            else:
                t = FB_INLINE.get(n)
                out += f"<{t}>{inline(c)}</{t}>" if t else inline(c)
            out += html.escape(c.tail or "", quote=False)
        return out

    def block(el, depth: int) -> str:
        out = []
        for c in el:
            n = _local(c.tag)
            if n == "title":
                h = min(6, depth + 1)
                out.append(f"<h{h}>" + "<br>".join(inline(p) for p in c if _local(p.tag) == "p") + f"</h{h}>")
            elif n == "p":
                out.append(f"<p>{inline(c)}</p>")
            elif n == "subtitle":
                out.append(f"<h4>{inline(c)}</h4>")
            elif n == "empty-line":
                out.append("<br>")
            elif n == "image":
                k = image(c)
                if k:
                    out.append(f'<figure><img src="img:{k}" alt=""></figure>')
            elif n in ("epigraph", "cite", "annotation"):
                out.append(f"<blockquote>{block(c, depth)}</blockquote>")
            elif n == "poem":
                out.append(f"<blockquote>{block(c, depth)}</blockquote>")
            elif n == "stanza":
                out.append("<p>" + "<br>".join(inline(v) for v in c if _local(v.tag) == "v") + "</p>")
            elif n == "text-author":
                out.append(f"<p><em>{inline(c)}</em></p>")
            elif n == "section":
                out.append(block(c, depth + 1))
            elif n == "table":
                rows = "".join("<tr>" + "".join(f"<{'th' if _local(x.tag) == 'th' else 'td'}>{inline(x)}</{'th' if _local(x.tag) == 'th' else 'td'}>"
                                                for x in r) + "</tr>" for r in c)
                out.append(f"<table>{rows}</table>")
        return "".join(out)

    def title_of(sec) -> str:
        t = next((x for x in sec if _local(x.tag) == "title"), None)
        return " ".join(re.sub(r"\s+", " ", "".join(p.itertext())).strip() for p in t if _local(p.tag) == "p") if t is not None else ""

    for body in (x for x in root if _local(x.tag) == "body"):
        notes = body.get("name") in ("notes", "comments")
        sections = [x for x in body if _local(x.tag) == "section"]
        intro = [x for x in body if _local(x.tag) in ("title", "epigraph", "image")]
        if notes:
            b.chapters.append({"title": title_of(body) or "Notes", "html": block(body, 1)})
            continue
        if intro:
            wrap = ET.Element("section")
            wrap.extend(intro)
            h = block(wrap, 0)
            if _text(h).strip() or "<img" in h:
                b.chapters.append({"title": title_of(body) or b.title, "html": h})
        if not sections:
            b.chapters.append({"title": b.title, "html": block(body, 0)})
        for sec in sections:
            b.chapters.append({"title": title_of(sec), "html": block(sec, 0)})
            if len(b.chapters) >= MAX_CHAPTERS:
                break
    b.chapters = [c for c in b.chapters if _text(c["html"]).strip() or "<img" in c["html"]]
    if not b.chapters:
        raise BookError("empty")
    return b


# ---------------------------------------------------------------------------------------------------------- TXT / HTML
CHAPTER_RE = re.compile(r"^\s*(глава|chapter|rozdział|розділ|часть|part|część|частина|книга|book|пролог|prologue|эпилог|epilogue)\b.{0,80}$", re.I)


def decode_text(data: bytes) -> str:
    if data.startswith(b"\xef\xbb\xbf"):
        return data[3:].decode("utf-8", "replace")
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16", "replace")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        pass
    sample = data[:20000]
    cyr = sum(1 for c in sample if 0xC0 <= c <= 0xFF)
    return data.decode("cp1251" if cyr > len(sample) * 0.2 else "cp1250", "replace")


def split_text(text: str, title: str) -> list[dict]:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    blocks = re.split(r"\n\s*\n", text) if text.count("\n\n") > text.count("\n") * 0.15 else text.split("\n")
    paras = [re.sub(r"\s*\n\s*", " ", p).strip() for p in blocks]
    chapters, cur, name, size = [], [], title, 0
    for p in paras:
        if not p:
            continue
        if CHAPTER_RE.match(p) and cur:
            chapters.append({"title": name, "html": _paras(cur)})
            cur, name, size = [], p[:120], 0
            continue
        if CHAPTER_RE.match(p) and not cur:
            name = p[:120]
            continue
        cur.append(p)
        size += len(p)
        if size > TEXT_CHUNK * 1.5 and not any(CHAPTER_RE.match(x) for x in paras[:2000]):
            chapters.append({"title": name, "html": _paras(cur)})
            cur, size = [], 0
            name = f"{title} · {len(chapters) + 1}"
    if cur:
        chapters.append({"title": name, "html": _paras(cur)})
    return chapters


def parse_txt(data: bytes, name: str) -> Book:
    b = Book(format="txt", title=re.sub(r"\.[a-z0-9]{1,5}$", "", name, flags=re.I))
    b.chapters = split_text(decode_text(data), b.title)
    if not b.chapters:
        raise BookError("empty")
    return b


def parse_html(data: bytes, name: str) -> Book:
    text = decode_text(data)
    t = re.search(r"<title[^>]*>(.*?)</title>", text, re.S | re.I)
    body, heading = clean_html(text)
    b = Book(format="html", title=html.unescape(t.group(1)).strip() if t else heading or re.sub(r"\.[a-z]+$", "", name))
    parts = re.split(r"(?=<h[12]>)", body)
    b.chapters = [{"title": re.sub(r"<[^>]+>", "", re.match(r"<h[12]>(.*?)</h[12]>", p, re.S).group(1)).strip() if p.startswith("<h") else b.title, "html": p}
                  for p in parts if _text(p).strip()] or [{"title": b.title, "html": body}]
    return b


# ---------------------------------------------------------------------------------------------------------- PDF
def _pdf_paras(text: str) -> list[str]:
    """Lines of a PDF page -> paragraphs: a short line that ends a sentence ends the paragraph; word-hyphens are joined."""
    lines = [l.strip() for l in text.split("\n")]
    if not lines:
        return []
    lengths = sorted(len(l) for l in lines if l)
    typical = lengths[len(lengths) * 3 // 4] if lengths else 60
    out, cur = [], ""
    for l in lines:
        if not l:
            if cur:
                out.append(cur)
            cur = ""
            continue
        if cur.endswith("-") and l[:1].islower():
            cur = cur[:-1] + l
        else:
            cur = f"{cur} {l}".strip()
        if len(l) < typical * 0.8 and l[-1:] in ".!?:»\"”…)":
            out.append(cur)
            cur = ""
    if cur:
        out.append(cur)
    return out


def parse_pdf(data: bytes, name: str) -> Book:
    try:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(data))
        if r.is_encrypted:
            try:
                r.decrypt("")
            except Exception as e:  # noqa: BLE001
                raise BookError("drm") from e
    except BookError:
        raise
    except Exception as e:  # noqa: BLE001
        raise BookError("bad_pdf") from e
    m = r.metadata or {}
    b = Book(format="pdf", title=str(m.get("/Title") or "").strip() or re.sub(r"\.pdf$", "", name, flags=re.I),
             author=str(m.get("/Author") or "").strip())
    pages = len(r.pages)
    starts: list[tuple[int, str]] = []
    try:
        for item in r.outline:
            if not isinstance(item, list):
                starts.append((r.get_destination_page_number(item), str(item.title).strip()))
    except Exception:  # noqa: BLE001
        starts = []
    starts = sorted({p: t for p, t in starts if 0 <= p < pages}.items())
    if len(starts) < 2:
        starts = [(p, f"{p + 1}–{min(p + 10, pages)}") for p in range(0, pages, 10)]
    elif starts[0][0] > 0:
        starts.insert(0, (0, b.title))
    for i, (start, title) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else pages
        paras = []
        for n in range(start, end):
            try:
                paras += _pdf_paras(r.pages[n].extract_text() or "")
            except Exception:  # noqa: BLE001
                continue
        if paras:
            b.chapters.append({"title": title, "html": _paras(paras)})
        if len(b.chapters) >= MAX_CHAPTERS:
            break
    if not b.chapters:
        raise BookError("no_text")                    # a scan without a text layer
    return b


# ---------------------------------------------------------------------------------------------------------- comics
def _natural(s: str) -> list:
    return [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", s)]


def parse_comic(z: zipfile.ZipFile, name: str) -> Book:
    """Manga / comics: a ZIP (CBZ) of page images, one page per screen. Folders inside become chapters / volumes."""
    pages = sorted((n for n in z.namelist() if n.lower().endswith(IMG_EXT) and not n.startswith("__MACOSX") and "/." not in "/" + n), key=_natural)
    if not pages:
        raise BookError("unsupported")
    b = Book(format="comic", title=re.sub(r"\.(cbz|zip)$", "", name, flags=re.I))
    if "ComicInfo.xml" in z.namelist():                     # the common metadata file of comic archives
        try:
            info = ET.fromstring(z.read("ComicInfo.xml"))
            get = lambda k: next((x.text for x in info if _local(x.tag) == k and x.text), "")  # noqa: E731
            b.title = get("Title") or get("Series") or b.title
            b.author = get("Writer") or get("Penciller") or ""
            b.lang = get("LanguageISO")
        except ET.ParseError:
            pass
    groups: dict[str, list] = {}
    for p in pages:
        groups.setdefault(posixpath.dirname(p), []).append(p)
    if len(groups) == 1:                                     # no folders: parts of PAGES_PER_PART pages
        only = next(iter(groups.values()))
        groups = {f"{i + 1}–{min(i + PAGES_PER_PART, len(only))}": only[i:i + PAGES_PER_PART] for i in range(0, len(only), PAGES_PER_PART)}
    for title, files in sorted(groups.items(), key=lambda kv: _natural(kv[0])):
        html_parts = []
        for f in files:
            ext = f.rsplit(".", 1)[-1].lower()
            key = b.add_image(z.read(f), {"jpg": "image/jpeg", "jpeg": "image/jpeg"}.get(ext, "image/" + ext))
            if key:
                html_parts.append(f'<figure class="cpage"><img src="img:{key}" alt=""></figure>')
                b.cover = b.cover or key
        if html_parts:
            b.chapters.append({"title": posixpath.basename(title) or title, "html": "".join(html_parts)})
    if not b.chapters:
        raise BookError("empty")
    return b


# ---------------------------------------------------------------------------------------------------------- entry
def parse(name: str, data: bytes) -> Book:
    low = name.lower()
    if data[:4] == b"PK\x03\x04":
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile as e:
            raise BookError("bad_zip") from e
        names = z.namelist()
        infos = z.infolist()
        if sum(i.file_size for i in infos) > 600 * 1024 * 1024 or len(infos) > 5000:
            raise BookError("too_large")
        if any(i.file_size > 1024 * 1024 and i.file_size > 100 * max(1, i.compress_size) for i in infos):
            raise BookError("bad_zip")                 # a "zip bomb": tiny inside the archive, huge when unpacked
        if any(n.endswith(".opf") for n in names) or "META-INF/container.xml" in names:
            book = parse_epub(z)
        else:
            fb = next((n for n in names if n.lower().endswith(".fb2")), None)
            if fb:
                book = parse_fb2(z.read(fb))
            else:
                book = parse_comic(z, name)
    elif data[:5] == b"%PDF-":
        book = parse_pdf(data, name)
    elif b"<FictionBook" in data[:3000]:
        book = parse_fb2(data)
    elif low.endswith((".html", ".htm", ".xhtml")) or data.lstrip()[:15].lower().startswith((b"<!doctype html", b"<html")):
        book = parse_html(data, name)
    elif low.endswith((".txt", ".text", ".md")) or b"\x00" not in data[:4000]:
        book = parse_txt(data, name)
    else:
        raise BookError("unsupported")
    for i, c in enumerate(book.chapters):
        c["title"] = (c["title"] or "").strip() or f"{i + 1}"
    book.title = book.title or re.sub(r"\.[a-z0-9]{1,5}$", "", name, flags=re.I)
    return book


def bundle(book: Book) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("book.json", json.dumps({**book.meta(), "cover_key": book.cover, "html": [c["html"] for c in book.chapters]}, ensure_ascii=False))
        for k, v in book.images.items():
            z.writestr(f"images/{k}", v, compress_type=zipfile.ZIP_STORED)
    return buf.getvalue()


def read_bundle(path) -> dict:
    with zipfile.ZipFile(path) as z:
        return json.loads(z.read("book.json"))


def bundle_image(path, key: str) -> bytes | None:
    if not re.fullmatch(r"\d{1,4}\.(jpg|png|gif|webp)", key):
        return None
    with zipfile.ZipFile(path) as z:
        try:
            return z.read(f"images/{key}")
        except KeyError:
            return None
