"""اختبار تشفير الأعمدة at-rest: فتح ملف SQLite brut-force وإثبات عدم قابلية
قراءة أي قيمة صحية/ملاحظة بنصّ صريح."""
from __future__ import annotations

import os

import pytest


def test_no_plaintext_health_value_in_raw_db(tmp_path, monkeypatch):
    os.environ.setdefault("FIELD_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
    from app.services.store import Store

    db = tmp_path / "enc.db"
    store = Store(db)
    SECRET_NOTE = "ملاحظة سرية 987654321"
    store.upsert_profile("u1", {"note" if False else "family_bleeding": SECRET_NOTE})
    store.upsert_daily_log("u1", "2026-01-01", {"note": SECRET_NOTE, "medications": "دواء سرّي"})

    # فتح الملف brut-force (بدون Store/解密) والبحث عن النص.
    raw = db.read_bytes()
    assert SECRET_NOTE.encode("utf-8") not in raw
    assert "دواء سرّي".encode("utf-8") not in raw

    # التحقق من فك التشفير عبر Store
    prof = store.get_profile("u1")
    assert prof["family_bleeding"] == SECRET_NOTE
    log = store.get_daily_log("u1", "2026-01-01")
    assert log["note"] == SECRET_NOTE
    assert log["medications"] == "دواء سرّي"


def test_missing_key_fails_loudly(monkeypatch):
    import app.services.field_crypto as fc
    from types import SimpleNamespace
    monkeypatch.setattr(fc, "settings", SimpleNamespace(field_encryption_key=""))
    with pytest.raises(RuntimeError):
        fc.encrypt("hello")
    with pytest.raises(RuntimeError):
        fc.decrypt("v1:aaaa:bbbb")
