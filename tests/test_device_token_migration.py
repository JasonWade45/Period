"""اختبارات ترحيل هوية الجهاز (device token) в production setting."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


class _ProdSettings:
    def __init__(self, real):
        self._real = real
    def __getattr__(self, name):
        return getattr(self._real, name)
    allow_legacy_query_user_key = False
    device_migration_enabled = True
    device_migration_until = "2027-01-01"
    device_migration_open = True
    api_key = ""


def _prod_settings(real_settings):
    return _ProdSettings(real_settings)


@pytest.fixture(autouse=True)
def _prod_mode(monkeypatch):
    import app.config as cfg
    import app.main as main
    real = cfg.settings
    fake = _prod_settings(real)
    monkeypatch.setattr(cfg, "settings", fake)
    monkeypatch.setattr(main, "settings", fake)


def test_fresh_user_registers_device_token(client):
    # تسجيل رمز جديد بدون legacy → device:<hash>
    token = "fresh-device-token-1"
    r = client.post("/v1/device/register", json={"token": token})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["user_key"].startswith("device:")
    # إرساله في X-User-Token يحلّ إلى نفس user_key
    r2 = client.get("/v1/profile", headers={"X-User-Token": token})
    assert r2.status_code == 200


def test_existing_user_claimed_once(store, client):
    # مستخدمة موجودة (anon-device-existing) مع بيانات
    store.upsert_profile("anon-device-existing", {"age_band": "25-29"})

    tok_a = "device-a-token"
    r = client.post("/v1/device/register",
                    json={"token": tok_a, "legacy_user_key": "anon-device-existing"})
    assert r.status_code == 200, r.text
    assert r.json()["user_key"] == "anon-device-existing"
    # البيانات قابلة للوصول بالرمز
    r2 = client.get("/v1/profile", headers={"X-User-Token": tok_a})
    assert r2.status_code == 200
    assert r2.json().get("age_band") == "25-29"

    # جهاز ثانٍ يحاول المطالبة بنفس المعرّف → 409
    tok_b = "device-b-token"
    r3 = client.post("/v1/device/register",
                     json={"token": tok_b, "legacy_user_key": "anon-device-existing"})
    assert r3.status_code == 409, r3.text

    # production setting: query string user_key مرفوض
    r4 = client.get("/v1/profile?user_key=anon-device-existing")
    assert r4.status_code == 401


def test_legacy_query_rejected_in_prod(client):
    r = client.get("/v1/profile?user_key=anon-device-anything")
    assert r.status_code == 401