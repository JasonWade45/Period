"""مستندات المعرفة الطبية (Markdown) — قراءة صارمة واستيراد كمسودات.

المستندات في `kb/knowledge/medical/*.md` مكتوبة بالعربية الفصحى المبسطة، ولكل
مستند رأس (front matter) يحمل نفس حقول مقاطع قاعدة المعرفة: `id`, `source_id`,
`title`, `topic`, `language`، مع قائمة مصادر تحمل الجهة والرابط وتاريخ القراءة.

قواعد صارمة هنا، لأن هذه معرفة طبية:
- كل مستند بلا مصدر واحد على الأقل (جهة + رابط + تاريخ قراءة) يُرفض.
- `status` يجب أن يكون `draft_unreviewed`، و`authored_by=ai_draft`: لا يدّعي
  الملف مراجعة طبية لم تحدث.
- كل مستند ينتهي بجملة التنبيه الإلزامية، وإلا رُفض.
- الاستيراد يمرّ من مسار البذرة نفسه (`ingest_seed_as_drafts`) فلا يصبح أي
  مقطع قابلًا للاستشهاد قبل اعتماد طبيبة.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..config import settings
from .pack import SEED_AUTHORED_BY, SEED_LICENSE_NOTE, SeedLoad, ingest_seed_as_drafts
from .schemas import IngestRecord

DISCLAIMER = "هذه معلومات صحية عامة وليست تشخيصًا. راجع طبيبًا للحالة الشخصية."
MEDICAL_SUBDIR = Path("knowledge") / "medical"
SEED_SOURCE_ID = "kb-seed"
REQUIRED_META = ("id", "title_ar", "title_en", "topic", "language")
SOURCE_FIELDS = ("org", "title", "url", "read_at")


class MedicalDocError(ValueError):
    """مستند طبي غير صالح — رسالة صريحة بدل استيراد صامت."""


@dataclass
class MedicalDoc:
    path: Path
    meta: dict[str, str]
    sources: list[dict[str, str]] = field(default_factory=list)
    body: str = ""

    @property
    def id(self) -> str:
        return self.meta["id"]

    @property
    def title(self) -> str:
        return f"{self.meta['title_ar']} — {self.meta['title_en']}"

    def to_record(self) -> IngestRecord:
        """يحوّل المستند إلى سجل استيراد مع تثبيت كاتب آلي وملاحظة ترخيص."""
        return IngestRecord(
            id=self.id,
            source_id=self.meta.get("source_id") or SEED_SOURCE_ID,
            title=self.title,
            topic=self.meta["topic"],
            language=self.meta.get("language") or "ar",
            content=self.body,
            source_refs_to_verify=list(self.sources),
            authored_by=SEED_AUTHORED_BY,
            license_note=SEED_LICENSE_NOTE,
        )


def parse_markdown(text: str, path: Path) -> MedicalDoc:
    """يقرأ رأس المستند (key: value) وقائمة المصادر (org | title | url | read_at)."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise MedicalDocError(f"{path.name}: لا يوجد رأس front matter")
    try:
        end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    except StopIteration as exc:
        raise MedicalDocError(f"{path.name}: الرأس غير مغلق بـ---") from exc

    meta: dict[str, str] = {}
    sources: list[dict[str, str]] = []
    in_sources = False
    for line in lines[1:end]:
        if line.startswith("  - ") and in_sources:
            parts = [p.strip() for p in line[4:].split("|")]
            if len(parts) != len(SOURCE_FIELDS):
                raise MedicalDocError(
                    f"{path.name}: مصدر بصيغة خاطئة (المطلوب: org | title | url | read_at)")
            sources.append(dict(zip(SOURCE_FIELDS, parts)))
            continue
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        key, value = key.strip(), value.strip()
        if key == "sources":
            in_sources = True
            continue
        in_sources = False
        meta[key] = value

    body = "\n".join(lines[end + 1:]).strip()
    doc = MedicalDoc(path=path, meta=meta, sources=sources, body=body)
    validate(doc)
    return doc


def validate(doc: MedicalDoc) -> None:
    name = doc.path.name
    for key in REQUIRED_META:
        if not doc.meta.get(key):
            raise MedicalDocError(f"{name}: الحقل {key} مطلوب")
    if doc.meta.get("status") != "draft_unreviewed":
        raise MedicalDocError(f"{name}: الحالة يجب أن تكون draft_unreviewed")
    if doc.meta.get("authored_by") != "ai_draft":
        raise MedicalDocError(f"{name}: authored_by يجب أن تكون ai_draft")
    if doc.meta.get("reviewed_by") or doc.meta.get("reviewed_at"):
        raise MedicalDocError(f"{name}: لا يجوز إدعاء مراجعة طبية في مستند آلي")
    if not doc.sources:
        raise MedicalDocError(f"{name}: لا يوجد أي مصدر — المستند مرفوض")
    for source in doc.sources:
        if not source["url"].startswith("http"):
            raise MedicalDocError(f"{name}: رابط مصدر غير صالح — {source['url']}")
        if not source["read_at"]:
            raise MedicalDocError(f"{name}: مصدر بلا تاريخ قراءة — {source['org']}")
    if not doc.body:
        raise MedicalDocError(f"{name}: المحتوى فارغ")
    if DISCLAIMER not in doc.body:
        raise MedicalDocError(f"{name}: جملة التنبيه الإلزامية غائبة")


def medical_dir(root: Path | str | None = None) -> Path:
    base = Path(root) if root is not None else Path(getattr(settings, "kb_dir", "kb"))
    return base / MEDICAL_SUBDIR


def load_medical_docs(root: Path | str | None = None) -> list[MedicalDoc]:
    """كل مستندات `kb/knowledge/medical/*.md` مرتبة بالاسم."""
    directory = medical_dir(root)
    if not directory.is_dir():
        raise MedicalDocError(f"مجلد المستندات الطبية غير موجود: {directory}")
    paths = sorted(directory.glob("*.md"))
    if not paths:
        raise MedicalDocError(f"لا توجد مستندات Markdown في {directory}")
    docs = [parse_markdown(p.read_text(encoding="utf-8"), p) for p in paths]
    ids = [d.id for d in docs]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        raise MedicalDocError(f"معرّفات مكررة: {', '.join(sorted(duplicates))}")
    return docs


def ingest_medical_docs(store, root: Path | str | None = None, *,
                        embedder: Any = None):
    """يستورد المستندات كمسودات عبر المسار الرسمي لبذرة المعرفة."""
    docs = load_medical_docs(root)
    seed = SeedLoad(records=[d.to_record() for d in docs])
    return seed, ingest_seed_as_drafts(store, seed, embedder=embedder)


__all__ = [
    "DISCLAIMER", "MedicalDoc", "MedicalDocError", "ingest_medical_docs",
    "load_medical_docs", "medical_dir", "parse_markdown",
]
