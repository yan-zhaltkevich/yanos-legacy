"""Turn the hand translations (i18n/_hand/*.txt, i18n/<id>/hand.txt) into JSON for mt.py:

    python tools/puter-apps/build_hand.py

A line is "English | Russian | Ukrainian | Polish | English for YanOS"; the last two are optional (empty = no change).
Lines starting with # are comments. A pattern (text with changing parts, see extract.py) starts with "p:" and its
translations use $1, $2…: "p:(.+?) tasks due | Задач к сроку: $1 | Завдань до терміну: $1".
"""
from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
I18N = HERE / "i18n"
COLS = ("ru", "uk", "pl", "en")


def parse(path: Path) -> dict[str, dict[str, str]]:
    out = {lang: {} for lang in COLS}
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = [x.strip() for x in line.split(" | ")]
        if len(parts) < 3:
            raise SystemExit(f"{path.name}:{n}: needs at least 'en | ru | uk'")
        src = parts[0]
        if src.startswith("p:"):                              # a text with changing parts: the same regex extract.py makes
            src, holes = "p:" + to_regex(src[2:]), True
        else:
            holes = False
        for lang, val in zip(COLS, parts[1:]):
            if holes and val:
                val = re.sub(r"\{(\d+)\}", r"$\1", val.replace("$", "$$"))
            if val and val != src:
                out[lang][src] = val
    return out


def to_regex(text: str) -> str:
    r"""'{1} has no legal move.' -> '(.+?)\ has\ no\ legal\ move\.' (as extract.pattern writes it)."""
    parts = [re.sub(r"\s+", " ", x) for x in re.split(r"\{\d+\}", text)]
    out = "".join(re.escape(x) + ("(.+?)" if k < len(parts) - 1 else "") for k, x in enumerate(parts)).strip()
    return re.sub(r"^(\\ )+|(\\ )+$", "", out)


def main() -> None:
    shared = {lang: {} for lang in COLS}
    for f in sorted((I18N / "_hand").glob("*.txt")):
        for lang, d in parse(f).items():
            shared[lang].update(d)
    for lang, d in shared.items():
        (I18N / "_hand" / f"{lang}.json").write_text(json.dumps(d, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
        print(f"_hand/{lang}.json: {len(d)}")
    for f in sorted(I18N.glob("*/hand.txt")):
        for lang, d in parse(f).items():
            p = f.parent / f"{lang}.hand.json"
            if d:
                p.write_text(json.dumps(d, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
            elif p.exists():
                p.unlink()
        print(f"{f.parent.name}/hand.txt")


if __name__ == "__main__":
    main()
