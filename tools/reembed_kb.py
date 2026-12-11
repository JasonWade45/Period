#!/usr/bin/env python3
"""إعادة تضمين كل مقاطع قاعدة المعرفة بنموذج المتجهات الحالي.

    python tools/reembed_kb.py --backend sentence-transformers
    python tools/reembed_kb.py --db data/kb.db --dry-run

لماذا إلزامية عند تغيير النموذج: كل نموذج له فضاء متجهات مختلف. متجه قديم من
نموذج A مع استعلام من نموذج B يعطي تشابهًا بلا معنى، فيصير البحث يعقّر بدل أن
يفشل بوضوح. هذا السكربت يعيد بناء كل المتجهات في فضاء واحد.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.kb.embedding import build_embedder  # noqa: E402
from app.kb.postgres import build_store  # noqa: E402
from app.kb.schemas import ChunkStatus  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass

    parser = argparse.ArgumentParser(description="إعادة تضمين مقاطع قاعدة المعرفة")
    parser.add_argument("--db", default=None, help="مسار SQLite")
    parser.add_argument("--backend", choices=["sqlite", "postgres"], default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    store = build_store(backend=args.backend, sqlite_path=args.db)
    chunks = store.list_chunks(list(ChunkStatus))
    print(f"مقاطع: {len(chunks)} | المخزن: {type(store).__name__}")
    if not chunks:
        return 0

    embedder = build_embedder()
    print(f"النموذج: {embedder.name}")
    if args.dry_run:
        print("(تجربة بلا كتابة)")
        return 0

    texts = [f"{c.title} {c.content}" for c in chunks]
    vectors = embedder.embed(texts)
    for chunk, vector in zip(chunks, vectors):
        store.set_embedding(chunk.id, vector)
    print(f"أُعيد تضمين {len(vectors)} مقطعًا")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
