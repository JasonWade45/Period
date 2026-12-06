"""تحليل المدخلات (Input analysis) — طبقة قبل الموديل.

يصنّف نية المستخدمة، يكتشف الطوارئ/الأزمة، ويستخرج كيانات (أرقام،
تواريخ) من الرسالة. يعمل بدون موديل (قواعد) ويمكن إثراؤه بموديل
(مفتاح GROQ_API_KEY_ANALYZE اختياري).
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

_INTENT_PATTERNS: list[tuple[str, tuple[str, ...]]] = [
    ("greeting", ("مرحبا", "هلا", "السلام", "hi", "hello", "hey")),
    ("emergency", ("نزيف", "إغماء", "ألم شديد", "bleeding", "faint", "severe pain")),
    ("crisis", ("انتحار", "أريد أن أموت", "suicide", "kill myself")),
    ("question", ("؟", "?", "ماذا", "كيف", "متى", "لماذا", "what", "how", "when", "why")),
    ("logging", ("سجّلت", "أضفت", "logged", "added")),
]

_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_NUM_RE = re.compile(r"\b(\d+(?:\.\d+)?)\b")


def _detect_intent(text: str) -> str:
    low = text.lower()
    for intent, words in _INTENT_PATTERNS:
        if any(w in low for w in words):
            return intent
    return "statement"


def _extract_dates(text: str) -> list[str]:
    out: list[str] = []
    for m in _DATE_RE.finditer(text):
        try:
            date.fromisoformat(m.group(1))
            out.append(m.group(1))
        except ValueError:
            continue
    return out


def _extract_numbers(text: str) -> list[float]:
    nums: list[float] = []
    for m in _NUM_RE.finditer(text):
        try:
            nums.append(float(m.group(1)))
        except ValueError:
            continue
    return nums


def analyze(message: str, locale: str | None = None) -> dict[str, Any]:
    """يُرجع تحليلًا هيكلّيًا للرسالة (بدون موديل)."""
    text = (message or "").strip()
    return {
        "intent": _detect_intent(text),
        "entities": {
            "dates": _extract_dates(text),
            "numbers": _extract_numbers(text),
        },
        "length": len(text),
        "locale": locale or "ar",
    }


def analyze_with_llm(message: str, locale: str | None = None) -> dict[str, Any]:
    """إثراء اختياري: إن وُجد مفتاح analyze، استخدم LLM لتصنيف أعمق.

    يعود للتحليل القاعدي عند أي خطأ (fail-safe).
    """
    base = analyze(message, locale)
    try:
        from .llm import build_llm_client

        client = build_llm_client("analyze")
        if client is None:
            return base
        system = (
            "أنتِ محلل مدخلات. أجيبي JSON فقط: "
            '{"intent": "...", "topics": [...], "severity": "low|medium|high"}'
        )
        user = f"الرسالة: {message}\nاللغة: {locale or 'ar'}"
        raw, _ = client.complete(system, user)
        import json

        parsed = json.loads(raw)
        base["llm"] = parsed
    except Exception:  # noqa: BLE001 — fail-safe
        base["llm"] = None
    return base
