"""Machine translation of the app texts, offline, on this computer (Argos Translate models, CTranslate2):

    pip install argostranslate        # once, then the en->pl/ru/uk models:
    python -c "import argostranslate.package as p; p.update_package_index(); [p.install_from_path(x.download()) for x in p.get_available_packages() if x.from_code == 'en' and x.to_code in ('pl', 'ru', 'uk')]"
    python tools/puter-apps/mt.py [id ...]

Reads i18n/<id>/texts.json (from extract.py) and writes i18n/<id>/<lang>.json. Texts already translated by hand
(i18n/_hand/<lang>.json, shared by all apps, and i18n/<id>/<lang>.hand.json for one app) win over the machine; the
machine's results are cached in i18n/_mt/<lang>.json, so a second run only translates what is new.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
I18N = HERE / "i18n"
LANGS = ("en", "pl", "ru", "uk")
MACHINE = {"pl"}            # good enough from the machine; Russian and Ukrainian come only from people (the models mangle UI words)
PKG = Path.home() / ".local" / "share" / "argos-translate" / "packages"


def load_model(lang: str):
    """The CTranslate2 model and the package's own tokenizer (SentencePiece or BPE, whichever the package has)."""
    import ctranslate2
    from argostranslate.tokenizer import BPETokenizer, SentencePieceTokenizer
    d = next(p for p in PKG.iterdir() if (p / "metadata.json").is_file() and json.loads((p / "metadata.json").read_text())["to_code"] == lang
             and json.loads((p / "metadata.json").read_text())["from_code"] == "en")
    tok = SentencePieceTokenizer(d / "sentencepiece.model") if (d / "sentencepiece.model").is_file() else BPETokenizer(d / "bpe.model", "en", lang)
    return ctranslate2.Translator(str(d / "model"), device="cpu", inter_threads=1, intra_threads=0), tok


def translate(lang: str, texts: list[str], batch: int = 48) -> list[str]:
    tr, tok = load_model(lang)
    out: list[str] = []
    # short ones first: batches of similar length run fastest
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    res = [""] * len(texts)
    for k in range(0, len(order), batch):
        idx = order[k:k + batch]
        toks = [tok.encode(texts[i]) for i in idx]
        hyp = tr.translate_batch(toks, beam_size=3, max_decoding_length=256, max_batch_size=batch)
        for i, h in zip(idx, hyp):
            res[i] = tok.decode(h.hypotheses[0]).strip()
        print(f"\r{lang}: {min(k + batch, len(order))}/{len(order)}", end="", file=sys.stderr, flush=True)
    print(file=sys.stderr)
    out[:] = res
    return out


HOLE = re.compile(r"\(\.\+\?\)")


def pattern_to_text(p: str) -> tuple[str, int]:
    """"(.+?) tasks due" -> ("{1} tasks due", 1): the regex as a sentence with numbered holes."""
    n = 0

    def hole(_):
        nonlocal n
        n += 1
        return f"{{{n}}}"
    text = HOLE.sub(hole, p)
    text = re.sub(r"\\(.)", r"\1", text)
    return text, n


def text_to_replacement(t: str, n: int) -> str | None:
    """Back from "{1} задач" to "$1 задач"; None if the machine lost or invented a hole."""
    found = re.findall(r"\{\s*(\d+)\s*\}", t)
    if sorted(set(map(int, found))) != list(range(1, n + 1)) or len(found) != n:
        return None
    return re.sub(r"\{\s*(\d+)\s*\}", r"$\1", t.replace("$", "$$"))


def fix(src: str, dst: str) -> str | None:
    """Throw away what the machine clearly broke; keep the shape of the original (trailing dots, colons, case)."""
    if not dst or len(dst) > len(src) * 3 + 20:
        return None
    if re.search(r"(\b\w+\b)(?:\s+\1\b){3,}", dst):          # a word repeated over and over
        return None
    for end in ("…", "...", ":", "?", "!"):
        if src.endswith(end) and not dst.endswith(end):
            dst = dst.rstrip(".") + end
    if not src.endswith(".") and dst.endswith(".") and not src.endswith(("…", "...")):
        dst = dst[:-1]
    if src[:1].isupper() and dst[:1].islower():
        dst = dst[:1].upper() + dst[1:]
    return dst


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--langs", default=",".join(LANGS))
    a = ap.parse_args()
    apps = [p.parent.name for p in sorted(I18N.glob("*/texts.json")) if not p.parent.name.startswith("_") and (not a.ids or p.parent.name in a.ids)]
    src = {app: json.loads((I18N / app / "texts.json").read_text(encoding="utf-8")) for app in apps}
    for lang in a.langs.split(","):
        hand = _json(I18N / "_hand" / f"{lang}.json")
        cache_path = I18N / "_mt" / f"{lang}.json"
        cache = _json(cache_path)
        machine = lang in MACHINE
        todo_s = sorted({s for d in src.values() for s in d["s"] if s not in hand and s not in cache}) if machine else []
        todo_p = sorted({p for d in src.values() for p in d["p"] if "p:" + p not in cache}) if machine else []
        if not machine:
            cache = {}
        ptexts = [pattern_to_text(p) for p in todo_p]
        if todo_s or todo_p:
            try:
                got = translate(lang, todo_s + [t for t, _ in ptexts])
            except (ImportError, StopIteration, OSError) as e:      # no translator on this computer: the cache only
                print(f"{lang}: {len(todo_s) + len(todo_p)} new texts stay English (machine translator unavailable: {e!r})", file=sys.stderr)
                todo_s, todo_p, got = [], [], []
            for s, g in zip(todo_s, got[:len(todo_s)]):
                cache[s] = fix(s, g)
            for p, (t, n), g in zip(todo_p, ptexts, got[len(todo_s):]):
                cache["p:" + p] = text_to_replacement(fix(t, g) or "", n)
            cache_path.parent.mkdir(exist_ok=True)
            cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
        for app, d in src.items():
            own = _json(I18N / app / f"{lang}.hand.json")
            s = {}
            for t in d["s"]:
                v = own.get(t) or hand.get(t) or cache.get(t)
                if v and v != t:
                    s[t] = v
            p = []
            for pat in d["p"]:
                v = own.get("p:" + pat) or hand.get("p:" + pat) or cache.get("p:" + pat)
                if v:
                    p.append([pat, v])
            p.sort(key=lambda x: -len(x[0]))                      # the longest (most specific) pattern is tried first
            (I18N / app / f"{lang}.json").write_text(json.dumps({"s": s, "p": p}, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
            print(f"{lang} {app:14} {len(s):6} texts {len(p):5} patterns")


def _json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


if __name__ == "__main__":
    main()
