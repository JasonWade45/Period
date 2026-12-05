"""بوّابة مجموعة الطوارئ الموسومة: أي miss يوقف البناء.

المجموعة في `eval/emergency_labelled.jsonl` (بذرة 84 عبارة، الهدف 300).
الملف هو مصدر الحقيقة للمقاييس في `tools/emergency_metrics.py` وهذا الاختبار.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from app.services.emergency_filter import check_message
from tools.emergency_metrics import DEFAULT_SET, load_labelled, measure

ROWS = load_labelled(DEFAULT_SET)


def test_labelled_set_exists_and_is_seeded():
    assert len(ROWS) >= 80
    labels = {r["label"] for r in ROWS}
    assert labels == {"medical", "crisis", "negative"}


@pytest.mark.parametrize("row", ROWS, ids=[r["text"][:40] for r in ROWS])
def test_every_labelled_phrase_is_classified_correctly(row):
    result = check_message(row["text"])
    if row["label"] == "negative":
        assert not result.triggered, f"فُعِّل خطأً: {row['text']}"
    else:
        assert result.triggered, f"miss: {row['text']}"
        assert result.kind == row["label"], (
            f"صُنّف {result.kind} بدل {row['label']}: {row['text']}")


def test_recall_and_precision_gate():
    metrics = measure(DEFAULT_SET)
    assert metrics["medical_recall"] == 1.0
    assert metrics["crisis_recall"] == 1.0
    assert metrics["false_positives"] == []
    assert metrics["precision"] == 1.0


def test_missing_file_is_not_silently_passed(tmp_path: Path):
    with pytest.raises(FileNotFoundError):
        load_labelled(tmp_path / "nope.jsonl")
