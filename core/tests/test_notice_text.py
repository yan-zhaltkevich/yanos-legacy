"""Notices carry a ready sentence in the reader's language (for the Android client)."""
from yanos_core.notices import _text


def test_notice_text():
    assert _text("update", {"v": "r1"}, "ru") == "YanOS обновился до версии r1"
    assert _text("dev_review", {"app": "Mines"}, "en") == "Your app «Mines» was reviewed"
    assert "«»" in _text("dev_review", {}, "en")          # a missing field leaves a blank, never an error
    assert _text("something_new", {}, "en") == "something_new"
