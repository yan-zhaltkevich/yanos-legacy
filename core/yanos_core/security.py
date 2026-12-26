"""Crypto helpers: Telegram initData check, signed user header for projects, tokens, log redaction."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from urllib.parse import parse_qsl

USER_HEADER = "X-YanOS-User"


def verify_init_data(init_data: str, bot_token: str, max_age: int = 86400, now: float | None = None) -> dict | None:
    """Validate Telegram Mini App initData (HMAC per Bot API docs). Returns the `user` dict or None."""
    if not init_data or not bot_token:
        return None
    data = dict(parse_qsl(init_data, keep_blank_values=True))
    received = data.pop("hash", "")
    if not received:
        return None
    check = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received):
        return None
    try:
        auth_date = int(data.get("auth_date", "0"))
        user = json.loads(data["user"])
    except (ValueError, KeyError):
        return None
    if (now or time.time()) - auth_date > max_age:
        return None
    return user if isinstance(user, dict) and "id" in user else None


def derive_key(master: bytes, label: str) -> bytes:
    return hmac.new(master, label.encode(), hashlib.sha256).digest()


def project_key(master: bytes, project: str) -> bytes:
    """Per-project key for X-YanOS-User; yanos-apply derives the same value into the project's env."""
    return derive_key(master, f"user-header:{project}")


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign_user(key: bytes, payload: dict, ttl: int = 300, now: float | None = None) -> str:
    body = dict(payload, exp=int((now or time.time()) + ttl))
    raw = _b64(json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode())
    return f"{raw}.{hmac.new(key, raw.encode(), hashlib.sha256).hexdigest()}"


def verify_user(key: bytes, value: str, now: float | None = None) -> dict | None:
    try:
        raw, sig = value.split(".", 1)
    except (AttributeError, ValueError):
        return None
    if not hmac.compare_digest(hmac.new(key, raw.encode(), hashlib.sha256).hexdigest(), sig):
        return None
    try:
        body = json.loads(_unb64(raw))
    except ValueError:
        return None
    return body if body.get("exp", 0) >= (now or time.time()) else None


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def redact(text: str, *secrets_: str) -> str:
    for s in secrets_:
        if s:
            text = text.replace(s, "***")
    return text
