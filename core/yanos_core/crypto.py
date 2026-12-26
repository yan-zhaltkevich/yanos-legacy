"""Encryption of users' own secrets (AI keys, mail passwords): AES-256-GCM, key derived from the master key.

The owner id is bound as associated data, so a ciphertext copied to another user's row does not decrypt.
"""
from __future__ import annotations

import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .security import derive_key


def _key(master: bytes) -> bytes:
    return derive_key(master, "user-secrets:v1")


def encrypt(master: bytes, owner: int, plaintext: str) -> bytes:
    nonce = os.urandom(12)
    return nonce + AESGCM(_key(master)).encrypt(nonce, plaintext.encode(), str(owner).encode())


def decrypt(master: bytes, owner: int, blob: bytes) -> str:
    return AESGCM(_key(master)).decrypt(blob[:12], blob[12:], str(owner).encode()).decode()


def hint(secret: str) -> str:
    """What the UI may show about a key: its last 4 characters."""
    return "…" + secret[-4:] if len(secret) >= 8 else "…"
