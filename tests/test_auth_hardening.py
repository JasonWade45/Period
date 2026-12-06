"""اختبارات الثغرتين الحرجتين: IDOR عبر user_key=user:<id>، وإلزامية AUTH_SECRET.

كل اختبار هنا يفشل على الكود القديم:
- `_resolve_user_key` كان يقبل `user:1` من العميل بلا توكن فيقرأ بيانات حساب آخر.
- `_secret_bytes` كان يرجع مفتاحًا افتراضيًا معروفًا في المستودع عند غياب
  AUTH_SECRET، فيمكن توقيع توكن صالح لأي حساب.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import app.main as main_mod
from app.services.auth import (
    AuthError,
    create_access_token,
    verify_access_token,
)

OLD_DEFAULT_SECRET = "cyclecare-local-dev-secret-change-in-production"


def _register(client: TestClient, username: str = "sara") -> dict:
    r = client.post(
        "/v1/auth/register",
        json={"username": username, "password": "Password123"},
    )
    assert r.status_code == 200, r.text
    return r.json()


# ------------------------------------------- IDOR: user:* بلا توكن

def test_account_user_key_without_token_is_rejected(client: TestClient):
    """قراءة بيانات حساب بكتابة `user:1` في الاستعلام يجب أن تُرفض بـ 401."""
    body = _register(client)
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    client.post("/v1/cycles", headers=headers,
                json={"start_date": "2026-08-01", "length_days": 5})

    account_key = body["user"]["user_key"]
    assert account_key == "user:1"

    for path in ("/v1/cycles", "/v1/symptoms", "/v1/daily-logs", "/v1/insights",
                 "/v1/profile", "/v1/consents", "/v1/predictions",
                 "/v1/export/full.json"):
        r = client.get(f"{path}?user_key={account_key}")
        assert r.status_code == 401, (path, r.status_code, r.text)

    # وبالتوكن الصحيح تعمل كما كانت.
    cycles = client.get("/v1/cycles", headers=headers).json()
    assert [c["start_date"] for c in cycles] == ["2026-08-01"]


def test_account_user_key_cannot_be_used_for_mutations(client: TestClient):
    """الأخطر: حذف بيانات حساب آخر بلا توكن."""
    body = _register(client)
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    client.post("/v1/cycles", headers=headers,
                json={"start_date": "2026-08-01", "length_days": 5})
    account_key = body["user"]["user_key"]

    assert client.delete(f"/v1/data?user_key={account_key}").status_code == 401
    assert client.put(f"/v1/profile?user_key={account_key}",
                      json={"age": 40}).status_code == 401
    # البيانات سليمة بعد المحاولتين.
    assert len(client.get("/v1/cycles", headers=headers).json()) == 1


def test_device_scoped_key_still_works_without_token(client: TestClient):
    """الوضع المحلي بلا حساب يبقى متاحًا: المعرّف العشوائي ليس معرّف حساب."""
    assert client.get("/v1/cycles?user_key=anon-device-12345").status_code == 200


def test_token_wins_over_conflicting_user_key(client: TestClient):
    """مع توكن صالح، ما تكتبه الواجهة لا يغيّر الحساب المقروء."""
    first = _register(client, "sara")
    second = _register(client, "mona")
    headers = {"Authorization": f"Bearer {first['access_token']}"}
    client.post("/v1/cycles", headers=headers,
                json={"start_date": "2026-07-01", "length_days": 4})

    r = client.get(f"/v1/cycles?user_key={second['user']['user_key']}", headers=headers)
    assert r.status_code == 200
    assert [c["start_date"] for c in r.json()] == ["2026-07-01"]


def test_chat_rejects_account_key_without_token(client: TestClient):
    body = _register(client)
    r = client.post("/v1/chat", json={
        "message": "إيه طول الدورة الطبيعية؟",
        "user_key": body["user"]["user_key"],
    })
    assert r.status_code == 401


def test_chat_emergency_reply_stays_open_and_reads_no_account_data(client: TestClient):
    """سلامة المستخدمة أولًا: رسالة الطوارئ لا تُحجب، لكن بلا وصول لبيانات الحساب."""
    body = _register(client)
    r = client.post("/v1/chat", json={
        "message": "بنزف كل ساعة وبرمي جلطات كبيرة",
        "user_key": body["user"]["user_key"],
    })
    assert r.status_code == 200
    assert r.json()["emergency"] is True


def test_ai_route_rejects_account_key_without_token(client: TestClient):
    r = client.post("/api/v1/ai/chat", json={"message": "سؤال", "user_key": "user:1"})
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "account_user_key_requires_token"


# ------------------------------------------- AUTH_SECRET إلزامي

def test_signing_requires_auth_secret(monkeypatch):
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    with pytest.raises(AuthError):
        create_access_token(1, "sara")
    with pytest.raises(AuthError):
        verify_access_token("body.signature")


def test_tokens_signed_with_the_old_default_secret_are_rejected():
    """التوكن المزوّر بالمفتاح القديم (المعروف من المستودع) لم يعد صالحًا."""
    forged = create_access_token(1, "sara", secret=OLD_DEFAULT_SECRET)
    with pytest.raises(AuthError):
        verify_access_token(forged)


def test_startup_refuses_to_run_without_auth_secret(monkeypatch):
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    with pytest.raises(RuntimeError):
        with TestClient(main_mod.app):
            pass
