"""The final polish before the test week: the new YanOS keyboard (loaded with the launcher, every text it shows is
translated, word lists for every layout), chats on a wide screen use the whole width, sheets leave softly."""
import json
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "yanos_core" / "web"
STR = json.loads((Path(__file__).resolve().parents[1] / "yanos_core" / "strings.json").read_text(encoding="utf-8"))


def test_yanos_keyboard_is_gone():
    page = (WEB / "launcher" / "index.html").read_text(encoding="utf-8")
    assert "kbd.js" not in page and not (WEB / "launcher" / "kbd.js").exists()            # people found it unneeded


def test_wide_chat_and_soft_sheets():
    css = (WEB / "tg.css").read_text(encoding="utf-8")
    assert ".page.chat-wide" in css and "scrollbar-gutter: stable" in css and ".scrim.out" in css
    chat = (WEB / "launcher" / "apps" / "chat.js").read_text(encoding="utf-8")
    assert "chat-wide" in chat and "innerWidth >= 1500" in chat
    tg = (WEB / "tg.js").read_text(encoding="utf-8")
    assert "scrim.remove()" not in tg and "vanish(" in tg


def test_viewers_fit_and_zoom_realms_exit_profile_photo():
    css = (WEB / "tg.css").read_text(encoding="utf-8")
    assert ".viewer-body > img, .viewer-body > video { position: absolute;" in css           # the whole photo / video fits
    assert ".clip video { position: absolute; inset: 0;" in css
    core = (WEB / "launcher" / "core.js").read_text(encoding="utf-8")
    assert "function photoZoom()" in core and '"wheel"' in core
    assert 'if (a === "chatprof")' in core                                                   # the photo button opens the photo sheet
    realms = (WEB / "launcher" / "apps" / "realms.js").read_text(encoding="utf-8")
    assert "back: true" in realms and 'if (ctx.args[0]) Y.gameMode("realms")' in realms
