import importlib.util
import time
from pathlib import Path

from helpers import BOT_TOKEN, make_init_data
from yanos_core.security import project_key, redact, sign_user, verify_init_data, verify_user

USER = {"id": 100000001, "first_name": "Ян", "username": "ligo6"}


def test_init_data_valid():
    assert verify_init_data(make_init_data(USER), BOT_TOKEN)["id"] == USER["id"]


def test_init_data_tampered_or_wrong_token():
    data = make_init_data(USER)
    assert verify_init_data(data.replace("100000001", "1"), BOT_TOKEN) is None
    assert verify_init_data(data, "999:other") is None
    assert verify_init_data("", BOT_TOKEN) is None


def test_init_data_expired():
    old = make_init_data(USER, auth_date=int(time.time()) - 2 * 86400)
    assert verify_init_data(old, BOT_TOKEN) is None


def test_user_header_roundtrip_and_tamper():
    key = project_key(b"m" * 32, "hello")
    value = sign_user(key, {"id": 1, "role": "owner"})
    assert verify_user(key, value)["role"] == "owner"
    assert verify_user(project_key(b"m" * 32, "other"), value) is None
    raw, sig = value.split(".")
    assert verify_user(key, raw + "." + "0" * len(sig)) is None
    assert verify_user(key, sign_user(key, {"id": 1}, ttl=-10)) is None


def test_hello_project_understands_core_header():
    spec = importlib.util.spec_from_file_location("hello_app", Path(__file__).parents[2] / "docs/examples/server-app/app.py")
    hello = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(hello)
    key = project_key(b"m" * 32, "hello")
    assert hello.verify_user(sign_user(key, {"id": 7, "name": "A"}), key)["id"] == 7
    assert hello.verify_user("garbage", key) is None


def test_redact():
    assert redact("https://api.telegram.org/bot123:ABC/getMe", "123:ABC") == "https://api.telegram.org/bot***/getMe"
