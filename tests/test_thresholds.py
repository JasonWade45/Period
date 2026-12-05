"""عتبات سريرية مركزية + حدّ أدنى للعيّنة قبل إعلان ارتباط عرض بمرحلة."""
from __future__ import annotations

from app.schemas import CycleStat, UserContext
from app.services import rules_engine
from app.services.thresholds import (
    THRESHOLDS,
    is_pending,
    pending_keys,
    uses_pending_threshold,
    value,
)


def test_registry_values_match_engine_constants():
    """نقل العتبات إلى ملف واحد لم يغيّر أي رقم."""
    assert rules_engine.MIN_CYCLES_FOR_PATTERN == value("MIN_CYCLES_FOR_PATTERN")
    assert rules_engine.MAX_BLEEDING_DAYS == value("MAX_BLEEDING_DAYS")
    assert rules_engine.AMENORRHEA_DAYS == value("AMENORRHEA_DAYS")
    assert rules_engine.SHORT_CYCLE_DAYS == value("SHORT_CYCLE_DAYS")
    assert rules_engine.LONG_CYCLE_DAYS == value("LONG_CYCLE_DAYS")
    assert rules_engine.IRREGULAR_SPREAD_HIGH == value("IRREGULAR_SPREAD_HIGH")


def test_every_threshold_has_status_and_no_silent_approval():
    for key, threshold in THRESHOLDS.items():
        assert threshold.status in {"approved", "pending_review"}, key
        if threshold.status == "approved":
            assert threshold.reviewer and threshold.reviewed_at, key
        else:
            assert is_pending(key)
    # لا مراجعة طبية موقّعة في هذا المستودع ⇒ القائمة غير فارغة بالتصميم.
    assert pending_keys()


def test_rules_map_to_their_thresholds():
    assert uses_pending_threshold("LONG_CYCLE")
    assert uses_pending_threshold("SYMPTOM_PHASE_CORRELATION")
    assert not uses_pending_threshold("UNKNOWN_RULE")


def _ctx(n_cycles: int) -> UserContext:
    starts = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"][:n_cycles]
    return UserContext(
        cycles_recorded=n_cycles,
        avg_cycle_days=31,
        last_cycles=[CycleStat(start_date=s, length_days=5) for s in starts],
    )


def _symptom(day: str) -> dict:
    return {"log_date": day, "symptom": "صداع", "severity": 2}


def test_correlation_requires_minimum_cycles():
    # ثلاثة أعراض في دورتين فقط — عيّنة أصغر من الحدّ الأدنى.
    symptoms = [_symptom("2026-01-02"), _symptom("2026-02-02"), _symptom("2026-01-03")]
    assert rules_engine.compute_symptom_phase_correlations(_ctx(2), symptoms) == []


def test_correlation_requires_minimum_occurrences():
    symptoms = [_symptom("2026-01-02"), _symptom("2026-02-02")]
    assert rules_engine.compute_symptom_phase_correlations(_ctx(3), symptoms) == []


def test_correlation_fires_only_with_enough_evidence():
    symptoms = [_symptom("2026-01-02"), _symptom("2026-02-02"), _symptom("2026-03-02")]
    findings = rules_engine.compute_symptom_phase_correlations(_ctx(3), symptoms)
    assert [f.rule_code for f in findings] == ["SYMPTOM_PHASE_CORRELATION"]
    assert "occurrences=3" in findings[0].evidence


def test_no_correlation_when_symptoms_spread_across_phases():
    # عرض واحد في كل مرحلة: لا نمط، ولا ارتباط.
    symptoms = [_symptom("2026-01-02"), _symptom("2026-02-09"), _symptom("2026-03-20")]
    assert rules_engine.compute_symptom_phase_correlations(_ctx(3), symptoms) == []


def test_insights_surface_pending_threshold_note(client):
    user = "device-threshold"
    for start in ("2026-01-01", "2026-02-10", "2026-03-22"):
        client.post(f"/v1/cycles?user_key={user}",
                    json={"start_date": start, "length_days": 5})

    body = client.get(f"/v1/insights?user_key={user}").json()

    assert "LONG_CYCLE" in body["rule_codes"]
    assert body["threshold_note"].strip()          # «مرجع عام، ناقشي طبيبتك»
