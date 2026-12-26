import json
import re
from pathlib import Path

from yanos_core import i18n
from yanos_core.strings_src import build

CORE = Path(__file__).parents[1] / "yanos_core"


def test_strings_json_is_generated_from_source():
    assert json.loads((CORE / "strings.json").read_text(encoding="utf-8")) == build(), \
        "run: python -m yanos_core.strings_src"


def test_every_key_has_all_languages():
    for key, values in build().items():
        for lang in i18n.LANGS:
            assert values.get(lang), f"{key} has no {lang}"


def test_placeholders_match_across_languages():
    for key, values in build().items():
        ph = {lang: sorted(re.findall(r"\{(\w+)\}", v)) for lang, v in values.items()}
        assert len(set(map(tuple, ph.values()))) == 1, f"{key}: {ph}"


def test_keys_used_in_code_exist():
    known = set(build())
    used = set()
    for f in (CORE / "web/launcher").rglob("*.js"):
        used |= set(re.findall(r'\bT\("([a-z0-9_.]+)"', f.read_text(encoding="utf-8")))
    for f in CORE.glob("*.py"):
        used |= set(re.findall(r'i18n\.t\(\s*"([a-z0-9_.]+)"', f.read_text(encoding="utf-8")))
    missing = used - known
    assert not missing, missing


def test_pick_and_fallback():
    assert i18n.pick("uk") == "uk" and i18n.pick("pl-PL") == "pl" and i18n.pick("be") == "ru" and i18n.pick("de") == "en"
    assert i18n.t("bot.saved_music", "ru", name="x.mp3") == "<b>x.mp3</b> добавлен в Музыку."
    assert i18n.t("no.such.key", "pl") == "no.such.key"
    assert i18n.from_accept_language("de-DE,de;q=0.9,pl;q=0.8") == "pl"
