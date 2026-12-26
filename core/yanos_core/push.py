"""Notifications on the phone / computer (Web Push), next to or instead of Telegram — the person chooses in Settings.

Standard Web Push: the browser subscribes with our VAPID key, we encrypt each message for that subscription
(RFC 8291, aes128gcm) and post it to the browser's push service. The VAPID key is derived from the master key, so
nothing extra has to be stored. Only well-known push services are contacted. On iPhone it works for YanOS added to
the Home Screen (iOS 16.4+).
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
import struct
import time
from urllib.parse import urlparse

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .security import derive_key

log = logging.getLogger("yanos.push")
PUSH_HOSTS = re.compile(r"(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com|push\.api\.chrome\.google\.com)$")
MODES = ("tg", "both", "push")


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def vapid_key(master: bytes) -> ec.EllipticCurvePrivateKey:
    n = int.from_bytes(derive_key(master, "vapid:v1"), "big") % (2 ** 255) or 1
    return ec.derive_private_key(n, ec.SECP256R1())


def public_key(master: bytes) -> str:
    return b64u(vapid_key(master).public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """RFC 8291 message encryption (aes128gcm, one record)."""
    ua_public, secret = b64d(p256dh), b64d(auth)
    as_key = ec.generate_private_key(ec.SECP256R1())
    as_public = as_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    shared = as_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    ikm = HKDF(hashes.SHA256(), 32, salt=secret, info=b"WebPush: info\x00" + ua_public + as_public).derive(shared)
    salt = os.urandom(16)
    cek = HKDF(hashes.SHA256(), 16, salt=salt, info=b"Content-Encoding: aes128gcm\x00").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt=salt, info=b"Content-Encoding: nonce\x00").derive(ikm)
    return salt + struct.pack(">I", 4096) + bytes([len(as_public)]) + as_public + AESGCM(cek).encrypt(nonce, payload + b"\x02", None)


def vapid_header(master: bytes, endpoint: str, subject: str) -> str:
    u = urlparse(endpoint)
    head = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    body = b64u(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": subject}).encode())
    r, s = decode_dss_signature(vapid_key(master).sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    jwt = f"{head}.{body}.{b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    return f"vapid t={jwt}, k={public_key(master)}"


def endpoint_ok(endpoint: str) -> bool:
    u = urlparse(endpoint)
    return u.scheme == "https" and bool(PUSH_HOSTS.search(u.hostname or ""))


class Push:
    def __init__(self, cfg, db):
        self.cfg, self.db = cfg, db
        self._tasks: set = set()

    def mode(self, uid: int) -> str:
        m = self.db.kv_get(f"notify:{uid}") or "tg"
        return m if m in MODES else "tg"

    def subs(self, uid: int) -> list[dict]:
        return [dict(r) for r in self.db._q("SELECT * FROM push_subs WHERE tg_id=?", (uid,))]

    async def send(self, uid: int, title: str, body: str, url: str = "/") -> int:
        sent = 0
        payload = json.dumps({"title": title[:120], "body": body[:400], "url": url}, ensure_ascii=False).encode()
        async with httpx.AsyncClient(timeout=15) as client:
            for s in self.subs(uid):
                if not endpoint_ok(s["endpoint"]):
                    continue
                try:
                    r = await client.post(s["endpoint"], content=encrypt(payload, s["p256dh"], s["auth"]), headers={
                        "authorization": vapid_header(self.cfg.master_key, s["endpoint"], f"https://{self.cfg.launcher}"),
                        "content-encoding": "aes128gcm", "content-type": "application/octet-stream", "ttl": "86400", "urgency": "normal"})
                    if r.status_code in (404, 410):          # the browser dropped the subscription
                        self.db._q("DELETE FROM push_subs WHERE endpoint=?", (s["endpoint"],))
                    elif r.status_code < 300:
                        sent += 1
                    else:
                        log.warning("push %s: %s", urlparse(s["endpoint"]).hostname, r.status_code)
                except httpx.HTTPError as e:
                    log.warning("push: %s", type(e).__name__)
        return sent

    def later(self, uid: int, title: str, body: str, url: str = "/") -> None:
        task = asyncio.get_running_loop().create_task(self.send(uid, title, body, url))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
