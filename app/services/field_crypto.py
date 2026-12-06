"""تشفير الأعمدة (at rest) — AES-256-GCM.

الاستخدام:
    from app.services.field_crypto import encrypt, decrypt
    cipher = encrypt("نص سرّي")  # "v1:<nonce_b64>:<ct_b64>"
    plain = decrypt(cipher)

المفتاح: `FIELD_ENCRYPTION_KEY` (base64 أو hex 32 بايت) في .env.
إن لم يُضبط المفتاح، تُعيد الدوال النص كما هو (وضع تطوير) — لا تُستخدم
في الإنتاج بدون مفتاح.
"""
from __future__ import annotations

import base64
import binascii
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from ..config import settings

_PREFIX = "v1:"


def _key_bytes(key: str | None = None) -> bytes | None:
    raw = (key if key is not None else settings.field_encryption_key or "").strip()
    if not raw:
        return None
    # base64 (مع/بدون padding)
    try:
        b = base64.b64decode(raw + "=" * (-len(raw) % 4), validate=False)
        if len(b) == 32:
            return b
    except (binascii.Error, ValueError):
        pass
    # hex
    try:
        b = bytes.fromhex(raw)
        if len(b) == 32:
            return b
    except ValueError:
        pass
    raise ValueError("FIELD_ENCRYPTION_KEY must be 32 bytes (base64 or hex)")


def encrypt(plaintext: str, key: str | None = None) -> str:
    """تشفير نص. يُرجع 'v1:<nonce>:<ciphertext>' (base64url).

    المفتاح إلزامي: لا توجد قيمة افتراضية، ولا «وضع تطوير» صامت.
    """
    kb = _key_bytes(key)
    if kb is None:
        raise RuntimeError("FIELD_ENCRYPTION_KEY is required to encrypt stored values")
    aes = AESGCM(kb)
    nonce = os.urandom(12)
    ct = aes.encrypt(nonce, plaintext.encode("utf-8"), None)
    return _PREFIX + base64.urlsafe_b64encode(nonce).rstrip(b"=").decode() + ":" + base64.urlsafe_b64encode(ct).rstrip(b"=").decode()


def decrypt(ciphertext: str, key: str | None = None) -> str:
    """فك تشفير. إن لم يكن مشفّرًا (لا prefix) يُرجع كما هو."""
    if not ciphertext or not ciphertext.startswith(_PREFIX):
        return ciphertext
    kb = _key_bytes(key)
    if kb is None:
        raise RuntimeError("FIELD_ENCRYPTION_KEY is required to decrypt stored values")
    parts = ciphertext[len(_PREFIX):].split(":")
    if len(parts) != 2:
        raise ValueError("malformed ciphertext")
    nonce = base64.urlsafe_b64decode(parts[0] + "=" * (-len(parts[0]) % 4))
    ct = base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4))
    aes = AESGCM(kb)
    return aes.decrypt(nonce, ct, None).decode("utf-8")


def is_encrypted(value: str) -> bool:
    return bool(value) and value.startswith(_PREFIX)