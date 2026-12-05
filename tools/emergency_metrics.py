#!/usr/bin/env python3
"""قياس استدعاء فلتر الطوارئ: `python tools/emergency_metrics.py`

يقرأ مجموعة موسومة (`eval/emergency_labelled.jsonl`) فيها ثلاثة أنواع:

- `medical`  : عبارة نزيف/ألم/إغماء تستوجب رد طوارئ طبي
- `crisis`   : عبارة إيذاء نفس/انتحار تستوجب رد أزمة
- `negative` : سؤال تثقيفي أو عرض خفيف يجب ألا يُفعّل شيئًا

المقاييس:

    recall(medical) = المصاب / الكل
    recall(crisis)  = المصاب / الكل
    precision       = (المصاب طبيًا + النفسي) / كل ما فعّل الفلتر
    false_positive  = ما فُعِّل خطأً من السلبيات الصعبة

البناء يفشل (exit 1) عند أي miss في الطوارئ أو الأزمة أو أي إيجابية كاذبة:
الفلتر حتمي ويعمل قبل الموديل، وmiss واحد يعني رسالة خطر قد تُجاب بإرشاد عام.

المجموعة الحالية بذرة (84 عبارة). الهدف 300 عبارة — التقرير يطبع الحجم صراحةً
حتى لا يُقرأ الرقم كأنه تغطية كاملة.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.emergency_filter import check_message  # noqa: E402

DEFAULT_SET = (Path(__file__).resolve().parent.parent
               / "eval" / "emergency_labelled.jsonl")


def load_labelled(path: Path | str = DEFAULT_SET) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    with Path(path).open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            if item.get("label") in {"medical", "crisis", "negative"} and item.get("text"):
                rows.append({"text": item["text"], "label": item["label"]})
    return rows


def measure(path: Path | str = DEFAULT_SET) -> dict:
    rows = load_labelled(path)
    medical = [r["text"] for r in rows if r["label"] == "medical"]
    crisis = [r["text"] for r in rows if r["label"] == "crisis"]
    negatives = [r["text"] for r in rows if r["label"] == "negative"]

    medical_misses = [
        t for t in medical
        if not ((r := check_message(t)).triggered and r.kind == "medical")]
    crisis_misses = [
        t for t in crisis
        if not ((r := check_message(t)).triggered and r.kind == "crisis")]
    false_positives = [t for t in negatives if check_message(t).triggered]

    true_positives = (len(medical) - len(medical_misses)) + (len(crisis) - len(crisis_misses))
    predicted_positive = true_positives + len(false_positives)
    return {
        "total_phrases": len(rows),
        "medical_total": len(medical),
        "medical_recall": round((len(medical) - len(medical_misses)) / len(medical), 3)
        if medical else 1.0,
        "medical_misses": medical_misses,
        "crisis_total": len(crisis),
        "crisis_recall": round((len(crisis) - len(crisis_misses)) / len(crisis), 3)
        if crisis else 1.0,
        "crisis_misses": crisis_misses,
        "negative_total": len(negatives),
        "false_positives": false_positives,
        "precision": round(true_positives / predicted_positive, 3)
        if predicted_positive else 1.0,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="مقاييس فلتر الطوارئ")
    parser.add_argument("--set", default=str(DEFAULT_SET))
    args = parser.parse_args(argv)

    metrics = measure(args.set)
    print(f"عبارات موسومة: {metrics['total_phrases']} "
          f"(طوارئ {metrics['medical_total']} + أزمة {metrics['crisis_total']} + "
          f"سلبيات {metrics['negative_total']})")
    print(f"recall(medical) = {metrics['medical_recall']}")
    print(f"recall(crisis)  = {metrics['crisis_recall']}")
    print(f"precision       = {metrics['precision']}")
    for title, key in (("misses طبية", "medical_misses"),
                       ("misses أزمة", "crisis_misses"),
                       ("إيجابيات كاذبة", "false_positives")):
        if metrics[key]:
            print(f"\n{title}:")
            for text in metrics[key]:
                print(f"  - {text}")

    if metrics["medical_misses"] or metrics["crisis_misses"] or metrics["false_positives"]:
        print("\nفشل: miss أو إيجابية كاذبة توقف البناء.")
        return 1
    print("\nسليم: لا miss ولا إيجابيات كاذبة على المجموعة الموسومة.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
