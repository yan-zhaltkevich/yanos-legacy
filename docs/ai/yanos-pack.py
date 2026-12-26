#!/usr/bin/env python3
"""Turns an AI answer into a ZIP for YanOS (admin: Store and prices: Upload an app (ZIP)).

    python yanos-pack.py answer.txt           : <id>.zip next to answer.txt
    python yanos-pack.py answer.txt -o my.zip

The answer must contain the files between lines "=== FILE: name ===" and "=== END FILE ===" (see PROMPT_APP.md).
Markdown fences around a file (```html ... ```) are removed. Before packing the files are checked: index.html and
yanos.json are there, the SDK is included, there are no requests to other sites, alert/confirm or forms, the manifest
is valid. Problems are printed; an error stops the packing, a warning does not. Python 3.8+, nothing to install.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

FILE_RE = re.compile(r"^[ \t]*={3}\s*FILE:\s*(.+?)\s*={3}[ \t]*\r?\n(.*?)^[ \t]*={3}\s*END(?: FILE)?\s*={3}[ \t]*$", re.M | re.S)
NAME_RE = re.compile(r"^[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$")
ID_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$")
CDNS = ("cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com", "fonts.googleapis.com", "fonts.gstatic.com")
TEXT = (".html", ".htm", ".js", ".mjs", ".css", ".json", ".svg", ".txt", ".md")
LANGS = ("en", "pl", "ru", "uk")


def strip_fence(body: str) -> str:
    lines = body.strip("\r\n").splitlines()
    if lines and lines[0].lstrip().startswith("```"):
        lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
    return "\n".join(lines) + "\n"


def parse(text: str) -> dict[str, str]:
    files: dict[str, str] = {}
    for name, body in FILE_RE.findall(text):
        name = name.strip().strip("`*\"' ").lstrip("./")
        if not NAME_RE.match(name) or ".." in name.split("/"):
            raise SystemExit(f"error: bad file name {name!r}")
        files[name] = strip_fence(body)
    return files


def check(files: dict[str, str]) -> tuple[list[str], list[str], dict]:
    err: list[str] = []
    warn: list[str] = []
    if "index.html" not in files:
        err.append("no index.html")
    manifest: dict = {}
    if "yanos.json" not in files:
        err.append("no yanos.json")
    else:
        try:
            manifest = json.loads(files["yanos.json"])
        except ValueError as e:
            err.append(f"yanos.json is not valid JSON: {e}")
    if manifest:
        if not ID_RE.match(str(manifest.get("id", ""))):
            err.append('yanos.json: "id" must be lowercase latin letters, digits and "-" (up to 32)')
        for key in ("title", "description"):
            v = manifest.get(key)
            if not isinstance(v, dict) or not v.get("en"):
                warn.append(f'yanos.json: "{key}" should be {{"en": ..., "pl": ..., "ru": ..., "uk": ...}}')
            else:
                missing = [lang for lang in LANGS if not v.get(lang)]
                if missing:
                    warn.append(f'yanos.json: "{key}" has no {", ".join(missing)}')
        if manifest.get("needs") not in (None, "", "both", "phone", "desktop", "landscape"):
            warn.append('yanos.json: "needs" should be "both", "phone", "desktop" or "landscape"')
    html = files.get("index.html", "")
    if html and "/_yanos/sdk.js" not in html:
        warn.append('index.html does not include <script src="/_yanos/sdk.js"></script> (no saves, records or name)')
    for name, body in files.items():
        if not name.lower().endswith(TEXT):
            warn.append(f"{name}: not a text file type YanOS expects")
        low = body.lower()
        for m in re.finditer(r"""(?:src|href)\s*=\s*["'](https?:)?//([^/"']+)""", body, re.I):
            if m.group(2).lower() not in CDNS:
                err.append(f"{name}: loads from {m.group(2)} (only {', '.join(CDNS[:3])} and Google Fonts are allowed)")
        for m in re.finditer(r"""(?:fetch|open)\s*\(\s*[^,)]*?["'`](https?:)?//([^/"'`]+)""", body, re.I):
            if m.group(2).lower() not in CDNS:
                err.append(f"{name}: sends a request to {m.group(2)} - YanOS apps may not talk to other sites")
        for word in ("alert(", "confirm(", "prompt("):
            if re.search(r"(?<![\w.])" + re.escape(word), body) or ("window." + word) in body:
                warn.append(f"{name}: uses {word[:-1]}() - use an in-page window instead")
        if name.endswith((".html", ".htm")) and re.search(r"<form\b[^>]*\baction\s*=", low):
            warn.append(f"{name}: a <form> with action - forms are not sent anywhere in YanOS")
        if re.search(r"\bTODO\b|your (?:code|logic) here|остальное без изменений", body, re.I):
            warn.append(f"{name}: looks unfinished (TODO / placeholder) - ask the AI for the full file")
    return err, warn, manifest


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(errors="replace")      # a Windows console that can not show some letters
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(description="Pack an AI answer into a YanOS app ZIP")
    ap.add_argument("answer", type=Path, help="text file with the AI answer")
    ap.add_argument("-o", "--out", type=Path, help="ZIP to write (default: <id>.zip next to the answer)")
    a = ap.parse_args(argv)
    files = parse(a.answer.read_text(encoding="utf-8-sig"))
    if not files:
        print('error: no files found - the answer must use "=== FILE: name ===" ... "=== END FILE ===" (see PROMPT_APP.md)')
        return 1
    err, warn, manifest = check(files)
    for name in sorted(files):
        print(f"  {name}  ({len(files[name].encode('utf-8')):,} bytes)")
    for w in warn:
        print("warning:", w)
    for e in err:
        print("error:", e)
    if err:
        print("Not packed. Ask the AI to fix the errors and send all files again.")
        return 1
    out = a.out or a.answer.with_name(f"{manifest.get('id', 'app')}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, body in sorted(files.items()):
            z.writestr(name, body)
    print(f"ok: {out}  - upload it in the YanOS admin: Store and prices: Upload an app (ZIP)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
