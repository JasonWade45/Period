#!/usr/bin/env python3
"""استيراد المستندات الطبية (Markdown) إلى قاعدة المعرفة.

    python tools/ingest_medical_kb.py --db data/kb.db
    python tools/ingest_medical_kb.py --backend postgres
    python tools/ingest_medical_kb.py --check-only        # فحص المستندات فقط

الاستيراد يمرّ من المسار الرسمي: `ingest_seed_as_drafts` — أي أن كل مقطع يدخل
كمسودة `draft_unreviewed` مكتوبة آليًا، ولا يصبح قابلًا للاستشهاد حتى تعتمده
طبيبة عبر `app.kb.review`.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.kb.medical_docs import ingest_medical_docs, load_medical_docs  # noqa: E402
from app.kb.postgres import build_store  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 — وحدة تحكم بلا reconfigure
            pass

    parser = argparse.ArgumentParser(description="استيراد المستندات الطبية إلى قاعدة المعرفة")
    parser.add_argument("--root", default=None, help="جذر الحزمة (افتراضي kb/)")
    parser.add_argument("--db", default=None, help="مسار SQLite")
    parser.add_argument("--backend", choices=["sqlite", "postgres"], default=None)
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--query", action="append", default=None,
                        help="استعلام للتحقق من الاسترجاع بعد الاستيراد (يمكن تكراره)")
    args = parser.parse_args(argv)

    docs = load_medical_docs(args.root)
    print(f"مستندات صالحة: {len(docs)}")
    for doc in docs:
        print(f"  - {doc.id} ({len(doc.sources)} مصادر)")
    if args.check_only:
        return 0

    store = build_store(backend=args.backend, sqlite_path=args.db)
    seed, report = ingest_medical_docs(store, args.root)
    print(f"المخزن: {type(store).__name__} | {len(seed.records)} سجلًا")
    print(report.summary())

    queries = args.query or ["علامات الخطر في النزيف", "تكيس المبايض"]
    from app.kb.embedding import build_embedder
    from app.kb.retrieval import HybridRetriever

    retriever = HybridRetriever(store, build_embedder(), allow_draft=True)
    for query in queries:
        result = retriever.retrieve(query, language="ar", top_k=3)
        print(f"\nاستعلام: {query}")
        for chunk in result.chunks:
            print(f"  - {chunk.id} [{chunk.status}] {chunk.score}")
        if not result.chunks:
            print(f"  (لا نتائج) {result.reason}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
