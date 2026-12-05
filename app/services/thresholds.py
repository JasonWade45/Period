"""مصدر واحد لكل عتبة سريرية رقمية في محرك القواعد.

لماذا ملف منفصل: العتبات كانت أرقامًا متناثرة في `rules_engine.py` بلا حالة
مراجعة، فيختلط الرقم المُعتمد سريريًا بالرقم المستخلص من مسودة تعليمية. هنا
لكل عتبة: القيمة، حالتها (`approved` أو `pending_review`)، ومن راجعها ومتى.

القاعدة الحاكمة: **لا يُغيَّر رقم هنا بلا توقيع طبيبة.** كل القيم الحالية
منقولة كما هي من الكود السابق (لم تُعدَّل قيمتها في هذا التغيير)، وحالتها
`pending_review` لأن لا مراجعة طبية موقّعة موجودة بعد — لذلك تظهر للمستخدمة
بصيغة «مرجع عام، ناقشي طبيبتك» بدل صيغة قطعية.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

ThresholdStatus = Literal["approved", "pending_review"]


@dataclass(frozen=True)
class Threshold:
    key: str
    value: int | float
    status: ThresholdStatus
    label_ar: str
    reviewer: str = ""
    reviewed_at: str = ""


def _t(key: str, value: int | float, label_ar: str,
       status: ThresholdStatus = "pending_review",
       reviewer: str = "", reviewed_at: str = "") -> Threshold:
    return Threshold(key=key, value=value, status=status, label_ar=label_ar,
                     reviewer=reviewer, reviewed_at=reviewed_at)


THRESHOLDS: dict[str, Threshold] = {
    t.key: t
    for t in (
        # ---------------------------------------------------- محرك القواعد الأساسي
        _t("MIN_CYCLES_FOR_PATTERN", 3,
           "أقل عدد دورات مسجّلة قبل استنتاج نمط"),
        _t("SYMPTOM_WINDOW_DAYS", 90, "نافذة النظر في سجل الأعراض (أيام)"),
        _t("REPEATED_SEVERE_THRESHOLD", 3,
           "عدد السجلات الشديدة خلال النافذة قبل التصعيد"),
        _t("MAX_BLEEDING_DAYS", 7, "أقصى طول نزيف مألوف (أيام)"),
        _t("LONG_BLEEDING_DAYS", 10, "طول نزيف بعيد عن المألوف (أيام)"),
        _t("AMENORRHEA_DAYS", 90, "توقف الدورة المستحق للتقييم (أيام)"),
        _t("SHORT_CYCLE_DAYS", 21, "أقصر دورة في المدى الشائع (أيام)"),
        _t("LONG_CYCLE_DAYS", 35, "أطول دورة في المدى الشائع (أيام)"),
        _t("IRREGULAR_SPREAD_DAYS", 7, "تفاوت يستحق المراقبة (أيام)"),
        _t("IRREGULAR_SPREAD_HIGH", 14, "تفاوت يستحق التقييم (أيام)"),
        # ------------------------------------------------- ارتباط الأعراض بالمرحلة
        # الحدّان الجديدان: بلا حدّ أدنى للعيّنة كان ارتباط يُعلَن من دورتين
        # ومرّتين فقط — وهو ارتباط عشوائي محتمل بلا دلالة.
        _t("SYMPTOM_PHASE_MIN_CYCLES", 3,
           "أقل عدد دورات قبل إعلان ارتباط عرض بمرحلة"),
        _t("SYMPTOM_PHASE_MIN_OCCURRENCES", 3,
           "أقل عدد تكرارات لنفس العرض في نفس المرحلة"),
        # ------------------------------------------------- عتبات وضع الظل (TODO)
        _t("INTERMENSTRUAL_MIN_CYCLES", 2, "نزيف بين الدورات: أقل عدد دورات"),
        _t("POST_COITAL_MIN_COUNT", 2, "نزيف بعد الجماع: أقل عدد مرات"),
        _t("FUNCTIONAL_PAIN_MIN_SCORE", 4, "ألم معطّل للحياة: أدنى درجة (من 5)"),
        _t("FUNCTIONAL_PAIN_MIN_CYCLES", 3, "ألم معطّل للحياة: أقل عدد دورات"),
        _t("ANEMIA_DIZZY_MIN_COUNT", 2, "نزيف كثيف + دوخة: أقل عدد مرات"),
    )
}


def value(key: str) -> int | float:
    """قيمة العتبة — خطأ صريح لمفتاح غير معروف بدل صمت."""
    try:
        return THRESHOLDS[key].value
    except KeyError as exc:  # pragma: no cover — حماية من خطأ كتابة
        raise KeyError(f"عتبة غير معروفة: {key}") from exc


def is_pending(key: str) -> bool:
    return THRESHOLDS[key].status == "pending_review"


def pending_keys() -> list[str]:
    return sorted(k for k, t in THRESHOLDS.items() if t.status == "pending_review")


# أي عتبات تحكم كل قاعدة — يحدّد إن كانت نتيجة القاعدة مبنية على عتبة
# بانتظار المراجعة، فتُعرض بصيغة «مرجع عام» لا صيغة قطعية.
RULE_THRESHOLDS: dict[str, tuple[str, ...]] = {
    "SHORT_CYCLE": ("SHORT_CYCLE_DAYS",),
    "LONG_CYCLE": ("LONG_CYCLE_DAYS",),
    "IRREGULAR_CYCLE": ("IRREGULAR_SPREAD_DAYS", "IRREGULAR_SPREAD_HIGH"),
    "LONG_BLEEDING": ("MAX_BLEEDING_DAYS", "LONG_BLEEDING_DAYS"),
    "AMENORRHEA": ("AMENORRHEA_DAYS",),
    "REPEATED_SEVERE_SYMPTOM": ("REPEATED_SEVERE_THRESHOLD", "SYMPTOM_WINDOW_DAYS"),
    "SYMPTOM_PHASE_CORRELATION": (
        "SYMPTOM_PHASE_MIN_CYCLES", "SYMPTOM_PHASE_MIN_OCCURRENCES"),
}


def uses_pending_threshold(rule_code: str) -> bool:
    """هل تعتمد هذه القاعدة على عتبة غير موقّعة طبيًا؟"""
    return any(is_pending(key) for key in RULE_THRESHOLDS.get(rule_code, ()))
