"""خصوصية الطبقة الخارجية: ما يخرج للمزوّد وما يُكتب في التدقيق.

هذه الاختبارات تحرس قواعد غير قابلة للتفاوض:
1. لا تواريخ ولا بريد ولا معرّفات جهاز في حمولة الموديل.
2. لا نص رسالة ولا نص إجابة في سجل التدقيق.
3. سياسة الاحتفاظ والتدوير تعملان، وحذف المستخدمة يحذف سطورها.
"""
from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from app.config import settings
from app.schemas import AuditEntry, CycleStat, Finding, Severity, UserContext
from app.services import audit
from app.services.prompt_builder import PromptBuilder


def _entry(**over) -> AuditEntry:
    base = dict(
        user_id=audit.user_fingerprint("device-xyz"),
        mode="chat",
        prompt_version="v1.2",
        findings=[Finding(rule_code="LONG_CYCLE", severity=Severity.MONITOR,
                          title="t", evidence=["avg_cycle_days=40"])],
        sources_ids=["kb-1"],
        used_model=True,
        request_excerpt="نص رسالة المستخدمة السري",
        response={"answer": "نص الإجابة الطويلة", "sources_used": ["kb-1"],
                  "emergency": False, "crisis": False, "needs_doctor": True},
    )
    base.update(over)
    return AuditEntry(**base)


@pytest.fixture
def audit_path(tmp_path, monkeypatch):
    """سجل مؤقت — لا يُلمس ملف المشروع الحقيقي."""
    path = tmp_path / "responses.jsonl"
    monkeypatch.setattr(audit, "settings",
                        replace(settings, audit_log_path=path, audit_max_bytes=0))
    return path


# ------------------------------------------------------------------ حمولة الموديل

def test_llm_payload_has_no_dates_or_identifiers():
    ctx = UserContext(
        age=29,
        cycles_recorded=4,
        avg_cycle_days=30,
        cycle_gaps=[29, 30, 31],
        last_cycles=[CycleStat(start_date="2026-01-01", length_days=5),
                     CycleStat(start_date="2026-02-01", length_days=4)],
    )
    payload = json.dumps(ctx.llm_payload(), ensure_ascii=False)
    assert "2026-01-01" not in payload
    assert "start_date" not in payload
    assert "device" not in payload.lower()
    assert ctx.llm_payload()["recent_bleeding_days"] == [5, 4]


def test_rendered_prompt_contains_no_raw_dates_or_email():
    ctx = UserContext(
        cycles_recorded=3,
        last_cycles=[CycleStat(start_date="2026-03-09", length_days=6)],
    )
    builder = PromptBuilder(settings.prompt_path, settings.prompt_version)
    system = builder.build(
        mode="chat", user_context=ctx, findings=[], sources=[],
        rules_glossary={}, current_date="2026-12-05",
        emergency_number="123", crisis_line="",
    )
    assert "2026-03-09" not in system
    assert "2026-12-05" in system          # التاريخ الحالي مقصود للسياق
    assert "@" not in system or "example" in system.lower()


# ------------------------------------------------------------------ سجل التدقيق

def test_audit_record_never_contains_message_or_answer_text(audit_path):
    audit.write(_entry(), extra={"language": "ar", "message_len": 24,
                                 "decision": "ok", "unexpected": "نص لا يجب أن يُكتب"})
    record = json.loads(audit_path.read_text(encoding="utf-8").strip().splitlines()[0])

    assert "نص رسالة المستخدمة السري" not in json.dumps(record, ensure_ascii=False)
    assert "نص الإجابة الطويلة" not in json.dumps(record, ensure_ascii=False)
    assert "unexpected" not in record              # whitelist للمفاتيح الإضافية
    assert record["rule_codes"] == ["LONG_CYCLE"]
    assert record["response"]["answer_len"] == len("نص الإجابة الطويلة")
    assert record["message_len"] == len("نص رسالة المستخدمة السري")
    assert record["decision"] == "ok"
    assert record["language"] == "ar"


def test_audit_user_fingerprint_is_not_reversible():
    assert audit.user_fingerprint("device-xyz") != "device-xyz"
    assert len(audit.user_fingerprint("device-xyz")) == 16
    assert audit.user_fingerprint("   ") == ""


def test_purge_older_than_respects_retention(audit_path):
    now = datetime.now(timezone.utc)
    old = {"user_id": "u1", "created_at": (now - timedelta(days=120)).isoformat()}
    fresh = {"user_id": "u1", "created_at": (now - timedelta(days=1)).isoformat()}
    audit_path.write_text(json.dumps(old) + "\n" + json.dumps(fresh) + "\n",
                          encoding="utf-8")

    assert audit.purge_older_than(days=90) == 1
    rows = [json.loads(x) for x in audit_path.read_text(encoding="utf-8").splitlines()]
    assert rows == [fresh]


def test_purge_user_removes_only_that_user(audit_path):
    mine = audit.user_fingerprint("device-a")
    other = audit.user_fingerprint("device-b")
    stamp = datetime.now(timezone.utc).isoformat()
    audit_path.write_text(
        "\n".join(json.dumps({"user_id": u, "created_at": stamp})
                  for u in (mine, other, mine, "")) + "\n",
        encoding="utf-8",
    )

    assert audit.purge_user(mine) == 2
    remaining = [json.loads(x)["user_id"]
                 for x in audit_path.read_text(encoding="utf-8").splitlines()]
    assert remaining == [other, ""]


def test_rotation_keeps_one_previous_file(tmp_path, monkeypatch):
    path = tmp_path / "responses.jsonl"
    monkeypatch.setattr(audit, "settings",
                        replace(settings, audit_log_path=path, audit_max_bytes=10))
    audit.write(_entry())
    audit.write(_entry())

    assert path.exists()
    assert (tmp_path / "responses.jsonl.1").exists()


# ------------------------------------------------------- الحذف يعني الحذف (1.5)

def test_delete_all_clears_audit_and_every_table(store, client, tmp_path, monkeypatch):
    """DELETE /v1/data يحذف سطور التدقيق وكل صفّ يحمل مفتاح المستخدمة."""
    audit_path = tmp_path / "responses.jsonl"
    monkeypatch.setattr(audit, "settings",
                        replace(settings, audit_log_path=audit_path, audit_max_bytes=0))
    user = "device-purge"

    client.post(f"/v1/cycles?user_key={user}", json={"start_date": "2026-06-05"})
    client.post(f"/v1/symptoms?user_key={user}",
                json={"log_date": "2026-06-06", "symptom": "صداع", "severity": 3})
    client.put(f"/v1/consents?user_key={user}",
               json={"consent_type": "ai_processing", "granted": True})
    # نكتب السطر مباشرة: تهيئة `client` تستبدل audit.write لبقية الاختبارات.
    audit_path.write_text(
        json.dumps({"user_id": audit.user_fingerprint(user)}) + "\n", encoding="utf-8")

    body = client.delete(f"/v1/data?user_key={user}").json()
    assert body["audit_entries_deleted"] == 1

    assert audit_path.read_text(encoding="utf-8").strip() == ""
    with store._connect() as conn:
        tables = [r["name"] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")]
        for table in tables:
            columns = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
            if "user_key" not in columns:
                continue
            left = list(conn.execute(
                f"SELECT COUNT(*) FROM {table} WHERE user_key = ?", (user,)).fetchone().values())[0]
            assert left == 0, f"leftovers in {table}"
