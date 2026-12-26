"""Collect the texts a person sees in a Puter app, to translate them for YanOS Edition:

    python tools/puter-apps/extract.py --src <everything>/src [id ...]

Writes tools/puter-apps/i18n/<id>/texts.json: {"s": [texts], "p": [patterns]}. A pattern is a text with parts that change,
"${n} tasks due" -> "(.+?) tasks due"; a translation uses $1, $2… for those parts (in any order).
Then the translations go to i18n/<id>/<lang>.json as {"s": {text: translation}, "p": [[pattern, translation]]}, and
pack.py puts them into the app. puter.js swaps the texts on the page as they appear (and in titles, placeholders…).
Nothing is lost when a text is missing: it just stays in English. Kept texts that no longer exist are harmless.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXTS = {".js", ".mjs", ".ts", ".tsx", ".jsx", ".html", ".svelte", ".vue"}
SKIP_DIRS = {"node_modules", "dist", "tests", "test", "__tests__", "e2e", "dev", "tools", "scripts", "docs", "store", "worker", "workers",
             ".git", "coverage", "vendor", "fixtures", "mocks", "__mocks__"}
SKIP_FILE = re.compile(r"(\.test\.|\.spec\.|\.d\.ts$|mock|fixture|sample-data|samples?\.|seed|demo-data|templates?/.*\.json)", re.I)

STR = re.compile(r"""'((?:[^'\\\n]|\\.){1,400})'|"((?:[^"\\\n]|\\.){1,400})"|`((?:[^`\\]|\\.){1,2000})`""", re.S)
TAG_TEXT = re.compile(r">([^<>]{1,300})<")
ATTR_TEXT = re.compile(r"""\b(?:placeholder|title|aria-label|alt|data-tooltip|label)\s*=\s*(?:"([^"]{1,300})"|'([^']{1,300})')""")
WORD = re.compile(r"[A-Za-z]{2,}")
CODEISH = re.compile(r"""^[\w$.\-/:#@*?=&%+]+$|^[.#][\w-]|://|\\[nrt]|^\s*[{[(<]|[;{}]\s*$|=>|&&|\|\||\(\)|^\w+\(|^--|^\$|^[a-z]+[A-Z]\w*$|^[a-z0-9_]+$|^[A-Z0-9_]{2,}$|\.(js|ts|css|png|svg|json|html|woff2?)\b|^(?:rgba?|hsla?|var|calc|url|translate|rotate|scale|matrix)\(""")
CSSISH = re.compile(r"^[a-z-]+\s*:\s*[^ ]+;?$|^(?:\d+(?:px|em|rem|%|ms|s|deg)\s*)+$|^[a-z]+(?:-[a-z]+)+$")


def clean(s: str) -> str | None:
    s = s.replace("\\'", "'").replace('\\"', '"').replace("\\n", " ").replace("\\u2019", "’").replace("\\u2014", "—").replace("\\u2026", "…")
    s = re.sub(r"&nbsp;", " ", s)
    s = re.sub(r"&amp;", "&", s)
    s = re.sub(r"\s+", " ", s).strip()
    if not s or len(s) > 300 or not WORD.search(s):
        return None
    one_word = " " not in s
    if one_word:                                             # one word: only "Today", "Settings", "PDF" (not "today", "btn-primary")
        return s if re.match(r"^[A-Z][a-z’']{1,24}[.!?…:]?$|^[A-Z][a-z]+(?:[A-Z][a-z]+){0,2}$|^[A-Z]{2,5}s?$", s) and not re.match(r"^[A-Z][a-z]+[A-Z]", s) else None
    if CSSISH.match(s) or s.startswith(("http", "data:", "M ", "M0", "m0")) or re.search(r"\b(?:function|return|const|let|var|import|export|querySelector|addEventListener)\b", s):
        return None
    if re.search(r"[<>{}\[\]\\|]|^\W", s):
        return None
    if len(re.findall(r"[a-z]", s, re.I)) < len(s) * 0.45:   # mostly symbols or numbers
        return None
    return s


def template(raw: str) -> tuple[str | None, list[str]]:
    """A template literal: (pattern or None, plain texts found inside its HTML)."""
    texts = []
    if "<" in raw and ">" in raw:
        for m in TAG_TEXT.finditer(raw):
            seg = m.group(1)
            if "${" in seg:
                p = pattern(seg)
                if p:
                    texts.append(("p", p))
            else:
                c = clean(seg)
                if c:
                    texts.append(("s", c))
        for m in ATTR_TEXT.finditer(raw):
            seg = m.group(1) or m.group(2)
            if "${" not in seg:
                c = clean(seg)
                if c:
                    texts.append(("s", c))
        return None, texts
    if "${" in raw:
        return pattern(raw), []
    c = clean(raw)
    return None, [("s", c)] if c else []


def pattern(raw: str) -> str | None:
    # split on ${…} (balanced braces), keep the static parts
    parts, i, depth, cur, holes = [], 0, 0, "", 0
    while i < len(raw):
        if raw.startswith("${", i) and depth == 0:
            parts.append(cur); cur = ""; depth = 1; i += 2; holes += 1
            continue
        if depth:
            if raw[i] == "{":
                depth += 1
            elif raw[i] == "}":
                depth -= 1
            i += 1
            continue
        cur += raw[i]; i += 1
    parts.append(cur)
    static = " ".join(parts)
    if holes > 4 or not re.search(r"[A-Za-z]{3,}", static) or not clean(re.sub(r"\s+", " ", static).strip() or "x"):
        return None
    if re.search(r"[<>{}=;]|://|^\s*$", static):
        return None
    norm = [re.sub(r"\s+", " ", p) for p in parts]
    if len(norm) >= 2 and not norm[0].strip() and not norm[-1].strip() and len("".join(norm).strip()) < 4:
        return None
    out = "".join(re.escape(p) + ("(.+?)" if k < len(norm) - 1 else "") for k, p in enumerate(norm)).strip()
    out = re.sub(r"^(\\ )+|(\\ )+$", "", out)
    return out if len(out) <= 300 else None


def extract(app_dir: Path) -> dict:
    s, p = set(), set()
    files = [f for f in app_dir.rglob("*") if f.suffix in EXTS and f.is_file()
             and not (set(f.relative_to(app_dir).parts[:-1]) & SKIP_DIRS) and not SKIP_FILE.search(f.relative_to(app_dir).as_posix())]
    for f in files:
        text = f.read_text(encoding="utf-8", errors="ignore")
        if f.suffix == ".html":
            for m in TAG_TEXT.finditer(re.sub(r"<(script|style)\b.*?</\1>", "", text, flags=re.S | re.I)):
                c = clean(m.group(1))
                if c:
                    s.add(c)
            for m in ATTR_TEXT.finditer(text):
                c = clean(m.group(1) or m.group(2) or "")
                if c:
                    s.add(c)
            continue
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
        text = re.sub(r"(?m)^\s*//.*$", "", text)
        for m in STR.finditer(text):
            if m.group(3) is not None:
                pat, found = template(m.group(3))
                if pat:
                    p.add(pat)
                for kind, v in found:
                    (s if kind == "s" else p).add(v)
            else:
                raw = m.group(1) if m.group(1) is not None else m.group(2)
                if "<" in raw and ">" in raw:
                    for kind, v in template(raw)[1]:
                        (s if kind == "s" else p).add(v)
                    continue
                c = clean(raw)
                if c:
                    s.add(c)
    return {"s": sorted(s), "p": sorted(p)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args()
    cat = json.loads((HERE / "apps.json").read_text(encoding="utf-8"))
    for app in cat["apps"]:
        if a.ids and app["id"] not in a.ids and app["src"] not in a.ids:
            continue
        r = extract(Path(a.src) / app["src"] / "src") if (Path(a.src) / app["src"] / "src").is_dir() else {"s": [], "p": []}
        idx = Path(a.src) / app["src"] / "index.html"
        if idx.is_file():
            r["s"] = sorted(set(r["s"]) | set(extract_html(idx)))
        out = HERE / "i18n" / app["id"] / "texts.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(r, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
        print(f"{app['id']:14} {len(r['s']):5} texts {len(r['p']):5} patterns")


def extract_html(f: Path) -> list[str]:
    text = re.sub(r"<(script|style)\b.*?</\1>", "", f.read_text(encoding="utf-8", errors="ignore"), flags=re.S | re.I)
    out = [clean(m.group(1)) for m in TAG_TEXT.finditer(text)] + [clean(m.group(1) or m.group(2) or "") for m in ATTR_TEXT.finditer(text)]
    return [x for x in out if x]


if __name__ == "__main__":
    main()
