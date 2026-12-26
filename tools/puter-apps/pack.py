"""Pack the Puter "Everything" apps as YanOS Edition apps: one ZIP each, ready for the admin (or install.py).

    python tools/puter-apps/pack.py --src <everything>/src --out <dir> [id ...]

Each app must be built first (`npm ci && npm run build` in <everything>/src/<app>; build.sh does all of them).
What happens to an app (nothing in its code is rewritten by hand):
  - Puter.js (https://js.puter.com/v2/) becomes YanOS's /_yanos/puter.js: loaded first in every page, the app's own
    loads of Puter point there too. puter.js gives the app the YanOS user, keeps its data and files in YanOS, adds
    YanOS Drive to its open and save dialogs and shows its texts in the person's language.
  - yanos-i18n/<lang>.json: the app's texts in Polish, Russian and Ukrainian (from i18n/<id>/, see extract.py).
  - yanos.json: names and descriptions in four languages, category, "made for a computer", the credits.
  - icon.png: the original icon, made smaller (YanOS takes up to 512 KB).
  - LICENSE (the original's) and NOTICE.txt (who made it, where its source is, what YanOS changed).
  - AGPL apps also carry source.zip: the source of exactly this version (the original's source, the changes, puter.js).
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PUTER_JS = ROOT / "core" / "yanos_core" / "web" / "puter.js"
LANGS = ("en", "pl", "ru", "uk")          # en: only the words about Puter, made about YanOS
LIMITS = {"zip": 60 * 1024 * 1024, "unpacked": 200 * 1024 * 1024, "files": 3000}
PUTER_URL = re.compile(r"(?:https?:)?//js\.puter\.com/v2/?")
SHIM = "/_yanos/puter.js"
TEXT = (".html", ".htm", ".js", ".mjs", ".cjs", ".css", ".json", ".webmanifest")
SKIP_SRC = {"node_modules", "dist", ".git", ".vite", "coverage", "playwright-report", "test-results"}


def catalog() -> dict:
    return json.loads((HERE / "apps.json").read_text(encoding="utf-8"))


CDN_OK = ("https://cdn.jsdelivr.net/", "https://cdnjs.cloudflare.com/", "https://unpkg.com/")


def rewrite_html(html: str, app_id: str, langs: list[str], i18n_v: str = "") -> str:
    # the original <script src=".../puter.js"> goes; ours is the very first script of <head>, so it is there before anything
    html = re.sub(r"<script\b[^>]*\bsrc=[\"']" + re.escape(SHIM) + r"[\"'][^>]*>\s*</script>\s*", "", html, flags=re.I)
    # scripts from other sites (visitor analytics) go: YanOS would block them anyway, and nobody's visits are counted
    html = re.sub(r"<script\b[^>]*\bsrc=[\"'](?:https?:)?//[^\"']+[\"'][^>]*>\s*</script>\s*",
                  lambda m: m.group(0) if any(c in m.group(0) for c in CDN_OK) else "", html, flags=re.I)
    html = re.sub(r"<script\b[^>]*>[^<]*\bplausible\b[^<]*</script>\s*", "", html, flags=re.I)
    head = (f'<meta name="yanos-app" content="{app_id}"><meta name="yanos-i18n" content="{",".join(langs)}" data-v="{i18n_v}">'
            f'<script src="{SHIM}"></script>')
    if re.search(r"<head\b[^>]*>", html, re.I):
        return re.sub(r"(<head\b[^>]*>)", lambda m: m.group(1) + head, html, count=1, flags=re.I)
    return head + html


def icon_png(src_app: Path) -> bytes | None:
    for name in ("icon.png", "public/icon-512.png", "icon-128.png", "public/icon-192.png", "public/icon.png"):
        p = src_app / name
        if p.is_file():
            data = p.read_bytes()
            if len(data) <= 480 * 1024:
                return data
            try:
                from PIL import Image
            except ImportError:
                sys.exit("Pillow is needed to make big icons smaller: pip install pillow")
            im = Image.open(io.BytesIO(data)).convert("RGBA")
            im.thumbnail((512, 512), Image.LANCZOS)
            for size in (512, 384, 256):
                buf = io.BytesIO()
                im.resize((size, size), Image.LANCZOS).save(buf, "PNG", optimize=True)
                if buf.tell() <= 480 * 1024:
                    return buf.getvalue()
            return buf.getvalue()
    return None


def license_of(src_app: Path, everything: Path, agpl: bool) -> tuple[str, str, str]:
    """(text, name, url) of the licence that applies to this app."""
    own = src_app / "LICENSE"
    text = own.read_text(encoding="utf-8") if own.is_file() else (everything / "LICENSE").read_text(encoding="utf-8")
    name = "AGPL-3.0" if agpl or "AFFERO" in text.upper() else "MIT"
    url = "https://www.gnu.org/licenses/agpl-3.0.html" if name == "AGPL-3.0" else "https://opensource.org/license/mit"
    return text, name, url


def notice(app: dict, cat: dict, lic: str) -> str:
    src = f"{cat['repo']}/tree/{cat['commit']}/src/{app['src']}"
    return f"""{app['title']['en']} — YanOS Edition

Based on "{app['src']}" from The Everything Project by {cat['by']}
  {cat['repo']} (commit {cat['commit']})
  Original source of this app: {src}
  Licence: {lic} (see LICENSE)

What YanOS changed (nothing else):
  - Puter.js (https://js.puter.com/v2/) is replaced by YanOS's /_yanos/puter.js, so the app runs inside YanOS:
    the YanOS user instead of a Puter account, data and files kept in YanOS, YanOS Drive in the open/save dialogs.
    Puter's cloud services (AI, workers, hosting, sharing, online play) are not available in this edition.
  - The app's texts are shown in Polish, Russian or Ukrainian when YanOS is in that language (yanos-i18n/).
  - YanOS files added: yanos.json, icon.png (smaller copy of the original icon), this NOTICE.txt
    {"and source.zip (the complete source of this version)" if lic.startswith("AGPL") else ""}

YanOS: https://github.com/yan-zhaltkevich (YanOS Edition apps)
"""


def source_zip(src_app: Path, app_id: str, out: io.BytesIO, changes: str) -> None:
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(src_app.rglob("*")):
            rel = p.relative_to(src_app)
            if p.is_file() and not (set(rel.parts) & SKIP_SRC):
                z.write(p, f"{src_app.name}/{rel.as_posix()}")
        z.writestr("YANOS-CHANGES.md", changes)
        z.write(PUTER_JS, "yanos/puter.js")
        z.write(HERE / "pack.py", "yanos/pack.py")
        for f in sorted((HERE / "i18n" / app_id).glob("*.json")):
            z.write(f, f"yanos/i18n/{f.name}")


def pack(app: dict, cat: dict, everything: Path, out_dir: Path) -> dict:
    src_app = everything / "src" / app["src"]
    dist = src_app / "dist"
    if not (dist / "index.html").is_file():
        raise SystemExit(f"{app['src']}: not built (no dist/index.html)")
    files: dict[str, bytes] = {}
    langs = [lang for lang in LANGS if (HERE / "i18n" / app["id"] / f"{lang}.json").is_file()]
    # a fingerprint of the translations: the page asks for them with it, so a new version is never an old cached one
    i18n_v = hashlib.sha256(b"".join((HERE / "i18n" / app["id"] / f"{lang}.json").read_bytes() for lang in langs)).hexdigest()[:10]
    for p in sorted(dist.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(dist).as_posix()
        data = p.read_bytes()
        if p.suffix.lower() in TEXT:
            text = data.decode("utf-8", errors="surrogateescape")
            text = PUTER_URL.sub(SHIM, text)
            if p.suffix.lower() in (".html", ".htm"):
                text = rewrite_html(text, app["id"], langs, i18n_v)
            data = text.encode("utf-8", errors="surrogateescape")
        files[rel] = data
    lic_text, lic, lic_url = license_of(src_app, everything, app.get("agpl", False))
    icon = icon_png(src_app)
    if icon:
        files["icon.png"] = icon
    files["LICENSE"] = lic_text.encode()
    files["NOTICE.txt"] = notice(app, cat, lic).encode()
    for lang in LANGS:
        d = HERE / "i18n" / app["id"] / f"{lang}.json"
        if d.is_file():
            files[f"yanos-i18n/{lang}.json"] = json.dumps(json.loads(d.read_text(encoding="utf-8")), ensure_ascii=False, separators=(",", ":")).encode()
    credits = {"edition": "YanOS Edition", "by": cat["by"], "license": lic, "license_url": lic_url,
               "source": f"{cat['repo']}/tree/{cat['commit']}/src/{app['src']}"}
    if lic.startswith("AGPL"):
        buf = io.BytesIO()
        source_zip(src_app, app["id"], buf, notice(app, cat, lic))
        files["source.zip"] = buf.getvalue()
        credits["source_zip"] = "source.zip"
    files["yanos.json"] = json.dumps({"id": app["id"], "title": app["title"], "description": app["description"], "icon": "🧩",
                                      "category": app["category"], "needs": app.get("needs", "desktop"), "version": cat["commit"][:7],
                                      "credits": credits, **({"eval": True} if app.get("eval") else {})}, ensure_ascii=False, indent=1).encode()
    unpacked = sum(len(v) for v in files.values())
    out_dir.mkdir(parents=True, exist_ok=True)
    zpath = out_dir / f"{app['id']}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for rel, data in files.items():
            z.writestr(rel, data)
    report = {"id": app["id"], "files": len(files), "unpacked": unpacked, "zip": zpath.stat().st_size,
              "i18n": [lang for lang in LANGS if f"yanos-i18n/{lang}.json" in files], "license": lic}
    problems = [k for k in ("zip", "unpacked", "files") if report[k] > LIMITS[k]]
    hosts = sorted({h for rel, d in files.items() if rel.endswith((".js", ".html")) for h in
                    re.findall(rb"https://([a-z0-9.-]+\.[a-z]{2,})", d) if not h.endswith((b"w3.org", b"puter.com", b"github.com", b"example.com"))})
    report["problems"], report["hosts"] = problems, [h.decode() for h in hosts][:12]
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="the 'src' folder of a checkout of HeyPuter/everything (built)")
    ap.add_argument("--out", required=True)
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args()
    cat = catalog()
    everything = Path(a.src).resolve().parent
    todo = [x for x in cat["apps"] if not a.ids or x["id"] in a.ids or x["src"] in a.ids]
    bad = False
    for app in todo:
        r = pack(app, cat, everything, Path(a.out))
        bad |= bool(r["problems"])
        print(f"{r['id']:14} {r['zip'] / 1e6:6.1f} MB zip {r['unpacked'] / 1e6:6.1f} MB {r['files']:5} files  "
              f"{r['license']:8} i18n={','.join(r['i18n']) or '-'}  {'TOO BIG: ' + ','.join(r['problems']) if r['problems'] else ''}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
