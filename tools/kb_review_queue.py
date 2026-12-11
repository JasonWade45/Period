#!/usr/bin/env python3
"""حزمة مراجعة المعرفة الطبية: كل ما ينتظر توقيع طبيبة في مكان واحد.

    python tools/kb_review_queue.py                 # عرض الملخص
    python tools/kb_review_queue.py --markdown out.md

تجمع:
1. مسودات نظام RAG القديم (`app/data/sources_draft.json`).
2. مستندات قاعدة المعرفة الطبية (`kb/knowledge/medical/*.md`) بمصادرها.
3. العتبات السريرية التي حالتها `pending_review`.

الأداة لا تعتمد شيئًا ولا تغيّر حالة أي مقطع: الاعتماد يحتاج اسم مراجع طبي،
ويتم عبر `app.kb.review` أو `tools/review_sources.py promote`.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings  # noqa: E402
from app.kb.medical_docs import load_medical_docs  # noqa: E402
from app.services.knowledge_review import list_pending  # noqa: E402
from app.services.thresholds import THRESHOLDS, pending_keys  # noqa: E402


def build_report() -> str:
    legacy = list_pending(settings.draft_sources_path)
    docs = load_medical_docs()
    pending = pending_keys()

    lines = ["# حزمة مراجعة المعرفة الطبية", "",
             "هذه قائمة بما ينتظر توقيع طبيبة. لا شيء هنا قابل للاستشهاد بعد.", "",
             f"- مسودات نظام RAG: {len(legacy)}",
             f"- مستندات قاعدة المعرفة: {len(docs)}",
             f"- عتبات سريرية بانتظار توقيع: {len(pending)}", "",
             "## مستندات قاعدة المعرفة", ""]
    for doc in docs:
        refs = "؛ ".join(f"{s['org']}: {s['title']} ({s['read_at']})" for s in doc.sources)
        lines += [f"### {doc.id}", f"- العنوان: {doc.title}",
                  f"- الموضوع: {doc.meta['topic']}", f"- المصادر: {refs}", ""]

    lines += ["## مسودات نظام RAG", ""]
    for item in legacy:
        refs = "؛ ".join(item.derived_from) or "—"
        lines += [f"- `{item.id}` — {item.section} — مستخلَص من: {refs}"]

    lines += ["", "## عتبات سريرية بانتظار توقيع", ""]
    for key in pending:
        t = THRESHOLDS[key]
        lines.append(f"- `{key}` = {t.value} — {t.label_ar}")
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description="حزمة مراجعة المعرفة الطبية")
    parser.add_argument("--markdown", default=None, help="اكتب الحزمة في ملف")
    args = parser.parse_args(argv)

    report = build_report()
    if args.markdown:
        Path(args.markdown).write_text(report, encoding="utf-8")
        print(f"كُتبت الحزمة: {args.markdown}")
    else:
        print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
