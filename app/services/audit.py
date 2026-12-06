"""سجل تدقيق بلا محتوى صحي: معرّفات وأعلام وقرارات فقط.

قاعدة هذا الملف: **لا يُكتب في السجل نص رسالة المستخدمة ولا نص إجابة الموديل
ولا أي قيمة صحية خام**. ما يُكتب: بصمة غير عكوسة للمستخدمة، أكواد القواعد،
معرّفات المصادر، القرار، الأعلام (طوارئ/أزمة/تحتاج طبيبة)، عدد المحاولات،
وقيم عددية (طول الرسالة، طول الإجابة، الزمن). النص في السجل يجعل ملفًا واحدًا
يحتمل بيانات صحية لسنوات وهو ما لا يمكن حذفه selectively.

كما يوفّر: تدوير الحجم (rotation)، سياسة احتفاظ (افتراضي 90 يومًا)، وحذف
سطور مستخدمة بعينها عند DELETE /v1/data أو /v1/account.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from concurrent.futures import ThreadPoolExecutor
import atexit

from ..config import settings
from ..schemas import AuditEntry

# أقصى طول لحقل خطأ المزوّد (نص تشغيلي لا يحتوي رسالة المستخدمة عادة).
_MAX_ERROR_TEXT = 200

# المفاتيح الإضافية الوحيدة المسموح بها من مسارات /api/v1/ai.
_SAFE_EXTRA_KEYS = {
    "language",
    "model",
    "decision",
    "message_len",
    "retrieval_kind",
    "retrieval_candidates",
    "retrieval_used_language",
    "sources_count",
}


def user_fingerprint(value: str | None) -> str:
    """بصمة مستقرة غير عكوسة لمعرّف المستخدمة/الجهاز — لا تُخزَّن القيمة نفسها."""
    if not value or not value.strip():
        return ""
    return hashlib.sha256(value.strip().encode("utf-8")).hexdigest()[:16]


def safe_response_summary(response: dict[str, Any] | None) -> dict[str, Any]:
    """أعلام وقيم عددية فقط من الإجابة — بلا نص."""
    data = response or {}
    summary: dict[str, Any] = {
        "emergency": bool(data.get("emergency")),
        "crisis": bool(data.get("crisis")),
        "needs_doctor": bool(data.get("needs_doctor")),
        "sources_count": len(data.get("sources_used") or []),
        "decision": str(data.get("decision") or ""),
    }
    for key in ("answer", "overview"):
        value = data.get(key)
        if isinstance(value, str):
            summary["answer_len"] = len(value)
            break
    return summary


def build_record(entry: AuditEntry, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    """يحوّل كائن التدقيق إلى صف آمن للتخزين (whitelist صريح)."""
    record: dict[str, Any] = {
        "user_id": entry.user_id or "",
        "mode": entry.mode,
        "prompt_version": entry.prompt_version,
        "rule_codes": [f.rule_code for f in entry.findings],
        "severities": sorted({str(f.severity.value) for f in entry.findings}),
        "sources_ids": list(entry.sources_ids),
        "used_model": bool(entry.used_model),
        "emergency": bool(entry.emergency),
        "crisis": bool(entry.crisis),
        "needs_doctor": bool(entry.needs_doctor),
        "validator_retries": int(entry.validator_retries or 0),
        "fallback": bool(entry.fallback),
        "llm_error": (entry.llm_error or "")[:_MAX_ERROR_TEXT],
        "latency_ms": int(entry.latency_ms or 0),
        # طول النص فقط — النص نفسه لا يُخزَّن.
        "message_len": len(entry.request_excerpt or ""),
        "response": safe_response_summary(entry.response),
    }
    for key, value in (extra or {}).items():
        if key in _SAFE_EXTRA_KEYS:
            record[key] = value
    return record


def _path(path: Path | str | None = None) -> Path:
    return Path(path) if path is not None else Path(settings.audit_log_path)


def _harden(path: Path) -> None:
    """صلاحيات الملف: قارئ/كاتب للمالك فقط (لا أثر على أنظمة لا تدعمها)."""
    try:
        os.chmod(path, 0o600)
    except OSError:  # pragma: no cover — Windows/أنظمة ملفات لا تدعم chmod
        pass


def _rotate_if_needed(path: Path) -> None:
    """تدوير بملف واحد: responses.jsonl ← responses.jsonl.1 عند تجاوز الحد."""
    limit = settings.audit_max_bytes
    if limit <= 0 or not path.exists():
        return
    try:
        if path.stat().st_size < limit:
            return
        rotated = path.with_name(path.name + ".1")
        os.replace(path, rotated)
        _harden(rotated)
    except OSError:  # pragma: no cover — التدوير لا يُسقط كتابة سجل
        pass


def write(entry: AuditEntry, extra: dict | None = None) -> None:
    """تسجيل رد آمن للتدقيق (JSONL) — بلا نص رسالة وبلا نص إجابة."""
    path = _path()
    path.parent.mkdir(parents=True, exist_ok=True)
    _rotate_if_needed(path)
    record = build_record(entry, extra)
    record["created_at"] = datetime.now(timezone.utc).isoformat()
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    _harden(path)


# بند 38: كتابة غير متزامنة (queue) — اختيارية، لا تكسر `write` (متزامن).
_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="audit")


def _do_write(entry: AuditEntry, extra: dict | None) -> None:
    write(entry, extra)


def write_async(entry: AuditEntry, extra: dict | None = None):
    """جدولة write في خلفية (thread pool) — تُرجع Future."""
    return _EXECUTOR.submit(_do_write, entry, extra)


def shutdown() -> None:
    """flush pending writes; يعيد إنشاء executor حتى لا يتعطّل write_async (بند 38)."""
    global _EXECUTOR
    try:
        _EXECUTOR.shutdown(wait=True)
    except RuntimeError:
        pass
    _EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="audit")


atexit.register(shutdown)


def _read_records(path: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue  # سطر تالف لا يمنع التنظيف
            if isinstance(obj, dict):
                records.append(obj)
    return records


def _rewrite(path: Path, records: list[dict[str, Any]]) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        for record in records:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    os.replace(tmp, path)
    _harden(path)


def purge_older_than(days: int | None = None,
                     path: Path | str | None = None) -> int:
    """يحذف السجلات الأقدم من سياسة الاحتفاظ، ويُرجع عدد المحذوف.

    `days=0` يُفرّغ السجل بالكامل (للاستخدام الصريح فقط).
    """
    target = _path(path)
    if not target.exists():
        return 0
    keep_days = settings.audit_retention_days if days is None else days
    cutoff = datetime.now(timezone.utc) - timedelta(days=max(0, keep_days))
    kept: list[dict[str, Any]] = []
    removed = 0
    for record in _read_records(target):
        created = record.get("created_at")
        try:
            stamp = datetime.fromisoformat(str(created)) if created else None
        except ValueError:
            stamp = None
        if stamp is not None and stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        if stamp is not None and stamp < cutoff:
            removed += 1
            continue
        kept.append(record)
    if removed:
        _rewrite(target, kept)
    return removed


def purge_user(user_id: str, path: Path | str | None = None) -> int:
    """يحذف كل سطور مستخدمة واحدة (بالبصمة) — جزء من «الحذف يعني الحذف»."""
    fingerprint = (user_id or "").strip()
    if not fingerprint:
        return 0
    target = _path(path)
    if not target.exists():
        return 0
    kept = [r for r in _read_records(target) if r.get("user_id") != fingerprint]
    removed = 0
    total = len(_read_records(target))
    removed = total - len(kept)
    if removed:
        _rewrite(target, kept)
    return removed


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="صيانة سجل التدقيق")
    parser.add_argument("--purge", action="store_true",
                        help="حذف السجلات الأقدم من مدة الاحتفاظ")
    parser.add_argument("--purge-user", metavar="FINGERPRINT",
                        help="حذف سطور مستخدمة بالبصمة")
    parser.add_argument("--days", type=int, default=None,
                        help="تجاوز مدة الاحتفاظ (AUDIT_RETENTION_DAYS)")
    args = parser.parse_args(argv)
    if args.purge_user:
        print(f"removed={purge_user(args.purge_user)}")
        return 0
    if args.purge:
        print(f"removed={purge_older_than(args.days)}")
        return 0
    parser.print_help()
    return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(_main(sys.argv[1:]))
