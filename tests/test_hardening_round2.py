"""اختبارات الإصلاحات الجديدة بعد المراجعة الثانية.

تُغطّي ما كان يُفعَل بصمت خطأ: تاريخ دورة في المستقبل، جلسات تجديد تبقى حيّة
بعد «حذف كل بياناتي»، حساب لا يمكن محوه، ترويسات أمنية غائبة، وتخمين كلمة
المرور بلا حد.
"""
from __future__ import annotations

import pytest

from app.services.security import login_throttle

PASSWORD = "Str0ng!passw0rd"


@pytest.fixture(autouse=True)
def _clear_login_throttle():
    """حالة عامة بين الاختبارات — تُفرَّغ قبل كل اختبار وبعده."""
    login_throttle.reset_all()
    yield
    login_throttle.reset_all()


def _register(client, username: str) -> dict:
    r = client.post("/v1/auth/register",
                    json={"username": username, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()


def _headers(body: dict) -> dict:
    return {"Authorization": f"Bearer {body['access_token']}"}


def test_future_cycle_start_is_rejected(client, store):
    r = client.post("/v1/cycles?user_key=dev-future", json={"start_date": "2099-01-01"})
    assert r.status_code == 422
    assert client.get("/v1/cycles?user_key=dev-future").json() == []


def test_delete_all_revokes_refresh_sessions_and_keeps_account(client, store):
    body = _register(client, "harden_sessions")
    out = client.delete("/v1/data", headers=_headers(body))
    assert out.status_code == 200
    assert out.json()["sessions_revoked"] >= 1

    refresh = client.post("/v1/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert refresh.status_code == 401

    # الحساب باقٍ عن قصد: «حذف بياناتي» ليس «إغلاق حسابي».
    login = client.post("/v1/auth/login",
                        json={"username": "harden_sessions", "password": PASSWORD})
    assert login.status_code == 200


def test_delete_account_erases_account_and_sessions(client, store):
    body = _register(client, "harden_delete")
    client.post("/v1/cycles", headers=_headers(body), json={"start_date": "2026-08-01"})

    out = client.delete("/v1/account", headers=_headers(body))
    assert out.status_code == 200
    assert out.json()["account_deleted"] is True
    assert out.json()["cycles_deleted"] == 1

    login = client.post("/v1/auth/login",
                        json={"username": "harden_delete", "password": PASSWORD})
    assert login.status_code == 401


def test_delete_account_requires_bearer(client, store):
    assert client.delete("/v1/account").status_code == 401


def test_security_and_cache_headers(client, store):
    r = client.get("/v1/cycles?user_key=dev-headers")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "SAMEORIGIN"
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["x-request-id"]


def test_request_id_is_echoed(client, store):
    r = client.get("/v1/meta", headers={"X-Request-Id": "abc123"})
    assert r.headers["x-request-id"] == "abc123"


def test_login_is_throttled_after_repeated_failures(client, store):
    _register(client, "harden_bruteforce")
    codes = [
        client.post("/v1/auth/login",
                    json={"username": "harden_bruteforce", "password": "wrong-pass"}).status_code
        for _ in range(12)
    ]
    assert 429 in codes
    blocked = client.post("/v1/auth/login",
                          json={"username": "harden_bruteforce", "password": "wrong-pass"})
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1


def test_successful_login_resets_throttle_counter(client, store):
    _register(client, "harden_reset")
    for _ in range(5):
        client.post("/v1/auth/login",
                    json={"username": "harden_reset", "password": "wrong-pass"})
    ok = client.post("/v1/auth/login",
                     json={"username": "harden_reset", "password": PASSWORD})
    assert ok.status_code == 200
    assert login_throttle.blocked_for("testclient:harden_reset") == 0


def test_health_reports_new_fields(client, store):
    data = client.get("/health").json()
    assert data["auth_secret_configured"] is True
    assert data["accounts_enabled"] is True
    assert isinstance(data["uptime_seconds"], int)
