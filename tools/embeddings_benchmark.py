"""معيار أداء للـ embeddings (بند 22).

الاستخدام:
    KB_EMBEDDING_BACKEND=local python tools/embeddings_benchmark.py
    KB_EMBEDDING_BACKEND=sentence-transformers KB_EMBEDDING_MODEL=BAAI/bge-m3 \\
        python tools/embeddings_benchmark.py
"""
from __future__ import annotations

import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.kb.embedding import build_embedder

CORPUS = [
    "الدورة الشهرية وآلام الحوض",
    "أعراض متلازمة ما قبل الحيض",
    "تتبع الإباضة ودرجة حرارة الجسم",
    "النزيف الشديد (menorrhagia)",
    "endometriosis أعراض",
    "متى يجب مراجعة الطبيب؟",
    "أعراض الطوارئ: ألم شديد مفاجئ",
    "تغذية ورياضة أثناء الدورة",
]


def main() -> int:
    print("backend:", settings.kb_embedding_backend)
    print("model:  ", settings.kb_embedding_model)
    embedder = build_embedder()
    try:
        embedder.embed([CORPUS[0]])
    except Exception as exc:  # pragma: no cover
        print("warmup failed:", exc)
        return 1
    t0 = time.perf_counter()
    vecs = embedder.embed(CORPUS)
    dt = time.perf_counter() - t0
    print(f"n={len(CORPUS)} dim={len(vecs[0])} time={dt:.3f}s "
          f"throughput={len(CORPUS)/dt:.1f} texts/s")

    def cos(a, b):
        dot = sum(x * y for x, y in zip(a, b))
        na = math.sqrt(sum(x * x for x in a))
        nb = math.sqrt(sum(x * x for x in b))
        return dot / (na * nb) if na and nb else 0.0

    print("cos(0,1)=", round(cos(vecs[0], vecs[1]), 3))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())