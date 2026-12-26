"""Translations: one source file (strings.json: key -> {en, pl, ru, uk}), English fallback.

Add a language: add its code to LANGS and a value to every key (a test checks completeness).
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

LANGS = ("en", "pl", "ru", "uk")
DEFAULT = "en"
NAMES = {"en": "English", "pl": "Polski", "ru": "Русский", "uk": "Українська"}
_ALIASES = {"be": "ru", "kk": "ru"}
SOURCE = Path(__file__).parent / "strings.json"


def pick(code: str | None) -> str:
    """Telegram language_code (or Accept-Language item) -> one of LANGS."""
    code = (code or "").lower().replace("_", "-").split("-")[0]
    if code in LANGS:
        return code
    return _ALIASES.get(code, DEFAULT)


def from_accept_language(header: str | None) -> str:
    for part in (header or "").split(","):
        code = part.split(";")[0].strip().lower().split("-")[0]
        if code in LANGS or code in _ALIASES:
            return pick(code)
    return DEFAULT


@lru_cache(maxsize=1)
def _source() -> dict[str, dict[str, str]]:
    return json.loads(SOURCE.read_text(encoding="utf-8"))


@lru_cache(maxsize=len(LANGS))
def table(lang: str) -> dict[str, str]:
    lang = pick(lang)
    return {k: v.get(lang) or v.get(DEFAULT) or k for k, v in _source().items()}


def t(key: str, lang: str | None = None, **kw) -> str:
    s = table(pick(lang)).get(key, key)
    return s.format(**kw) if kw else s


def user_lang(user: dict | None) -> str:
    if not user:
        return DEFAULT
    return pick(user.get("lang_pref") or user.get("lang"))
