import asyncio

import pytest

from helpers import BOT_TOKEN
from yanos_core.bot import Bot
from yanos_core.config import Config
from yanos_core.db import DB
from yanos_core.projects import Ctl, Registry

OWNER = 100000001


@pytest.fixture
def bot(tmp_path):
    cfg = Config(domain="example.test", admin_host="yanos-x.example.test", owner_id=OWNER, bot_username="yan_os_bot",
                 projects_file=tmp_path / "p.json", background=False, bot_token=BOT_TOKEN, master_key=b"k" * 32)
    b = Bot(cfg, DB(":memory:"), Registry(cfg.projects_file, cfg.domain), Ctl(tmp_path / "s"))
    b.calls = []

    async def fake_api(method, **params):
        b.calls.append((method, params))
        return {}
    b.api = fake_api
    return b


def msg(uid, text, chat_type="private"):
    return {"update_id": 1, "message": {"from": {"id": uid, "first_name": "Guest"}, "chat": {"id": uid, "type": chat_type},
                                        "text": text}}


def run(coro):
    return asyncio.run(coro)


def test_stranger_start_creates_one_request_and_gets_silence(bot):
    run(bot.handle(msg(42, "/start")))
    assert bot.db.get_user(42)["status"] == "pending"
    # the person gets one "request sent" message, the owner gets the request
    assert [(m, p["chat_id"]) for m, p in bot.calls] == [("sendMessage", 42), ("sendMessage", OWNER)]
    bot.calls.clear()
    run(bot.handle(msg(42, "/start")))
    run(bot.handle(msg(42, "hello?")))
    assert bot.calls == []


def test_stranger_without_start_is_ignored(bot):
    run(bot.handle(msg(43, "hi")))
    assert bot.db.get_user(43) is None and bot.calls == []


def test_group_messages_ignored(bot):
    run(bot.handle(msg(44, "/start", chat_type="group")))
    assert bot.calls == []


def test_owner_approves_then_user_is_greeted(bot):
    run(bot.handle(msg(42, "/start")))
    bot.calls.clear()
    cq = {"update_id": 2, "callback_query": {"id": "c", "from": {"id": OWNER}, "data": "jr:a:42",
                                             "message": {"chat": {"id": OWNER}, "message_id": 5}}}
    run(bot.handle(cq))
    assert bot.db.get_user(42)["status"] == "approved"
    assert ("sendMessage", 42) in [(m, p.get("chat_id")) for m, p in bot.calls]
    bot.calls.clear()
    run(bot.handle(msg(42, "/start")))
    assert ("setMyCommands", {"type": "chat", "chat_id": 42}) in [(m, p.get("scope")) for m, p in bot.calls]   # their /upload menu
    assert [p["chat_id"] for m, p in bot.calls if m == "sendMessage"][0] == 42


def test_stranger_callbacks_are_ignored(bot):
    cq = {"update_id": 3, "callback_query": {"id": "c", "from": {"id": 99}, "data": "jr:a:99"}}
    run(bot.handle(cq))
    assert bot.calls == [] and bot.db.get_user(99) is None


def test_request_notifications_are_rate_limited(bot):
    for uid in range(1000, 1015):
        run(bot.handle(msg(uid, "/start")))
    assert len([1 for m, p in bot.calls if p["chat_id"] == OWNER]) == 10
    assert bot.db.count_pending() == 15
