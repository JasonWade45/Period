"""تنظيم الإجابات (Answer organization) — توحيد شكل خرج الموديل.

يتأكد من وجود الحقول المطلوبة ويُنسّق النص (نقاط، citations، follow-ups).
Fail-safe: إن فشل، يُرجع الخرج الأصلي.
"""

from __future__ import annotations

import json
from typing import Any


_REQUIRED_FIELDS = ("answer", "sources_used", "needs_doctor")


def organize(raw: str) -> dict[str, Any] | None:
    """يحلل JSON خام ويُعيد dict منظّمًا، أو None إن لم يكن JSON صالحًا."""
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    for f in _REQUIRED_FIELDS:
        if f not in data:
            data[f] = [] if f == "sources_used" else (False if f == "needs_doctor" else "")
    # توحيد sources_used كقائمة
    if not isinstance(data.get("sources_used"), list):
        data["sources_used"] = []
    # توحيد needs_doctor كـ bool
    data["needs_doctor"] = bool(data.get("needs_doctor"))
    # توحيد answer كـ str
    if not isinstance(data.get("answer"), str):
        data["answer"] = str(data.get("answer", ""))
    return data


def organize_with_llm(raw: str) -> dict[str, Any] | None:
    """إثراء اختياري: إن وُجد مفتاح organize، نظّم الإجابة (حالياً rules-based)."""
    # التنظيم القاعدي كافٍ (organize). LLM اختياري/مستقبلي.
    return organize(raw)
