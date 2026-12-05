"""وضع الاسترجاع النشط (3.1) والمطابقة الصرفية العربية (3.2)."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

import app.main as main
from app.kb.retrieval import RetrievalResult
from app.kb.schemas import ChunkStatus, KbChunk, KbSource, RetrievedChunk
from app.kb.store import SqliteKbStore
from app.services.arabic import stem_arabic


def _chunk(chunk_id: str, content: str) -> KbChunk:
    return KbChunk(
        id=chunk_id, source_id="src-test", title="عنوان", topic="أساسيات",
        language="ar", content=content, status=ChunkStatus.APPROVED,
        reviewed_by="د. اختبارية", reviewed_at="2026-09-01",
    )


# ------------------------------------------------------------------ المطابقة

def test_light_stemmer_unifies_common_inflections():
    assert stem_arabic("الدورات") == "دور"
    assert stem_arabic("دورة") == "دور"
    assert stem_arabic("النزيف") == "نزيف"
    assert stem_arabic("من") == "من"          # كلمات قصيرة لا تُمسّ


def test_keyword_search_matches_inflected_forms(tmp_path):
    store = SqliteKbStore(tmp_path / "kb.db")
    store.upsert_source(KbSource(id="src-test", name="مصدر اختباري",
                                 licence="test-only", approved_for_ingest=False))
    store.upsert_chunk(_chunk("c1", "أسباب تأخر الدورة الشهرية وتغيّر موعدها."))
    # أي مقطع جديد يبدأ مسودة، ولا يُعتمد إلا بعد مراجعة طبية صريحة.
    store.set_status("c1", ChunkStatus.PHYSICIAN_REVIEWED,
                     reviewer="د. اختبارية", reviewed_at="2026-09-01")
    store.set_status("c1", ChunkStatus.APPROVED,
                     reviewer="د. اختبارية", reviewed_at="2026-09-01")

    # «الدورات» (جمع) يجب أن تجد «الدورة» (مفرد) في المقطع.
    hits = store.keyword_search("الدورات الشهرية", 5, [ChunkStatus.APPROVED], "ar")

    assert [cid for cid, _ in hits] == ["c1"]


# ------------------------------------------------------------------ وضع المسار

def _retrieved() -> RetrievedChunk:
    return RetrievedChunk(id="kb-1", source_id="src-test", title="طول الدورة",
                          topic="أساسيات", language="ar", content="نص اختباري.",
                          score=0.5, status="approved")


class _Retriever:
    def __init__(self, result=None, error: Exception | None = None):
        self.result, self.error = result, error
        self.calls: list[tuple[str, str | None]] = []

    def retrieve(self, query: str, *, language=None):
        self.calls.append((query, language))
        if self.error:
            raise self.error
        return self.result


def test_v1_chat_retrieves_through_the_hybrid_retriever(monkeypatch):
    retriever = _Retriever(RetrievalResult([_retrieved()]))
    monkeypatch.setattr(main, "_ai_pipeline",
                        SimpleNamespace(deps=SimpleNamespace(retriever=retriever)))

    sources = main._retrieve_sources("إيه طول الدورة؟", "ar")

    assert [s.id for s in sources] == ["kb-1"]
    assert sources[0].source_name == "src-test"
    assert retriever.calls and retriever.calls[0][1] == "ar"


def test_v1_chat_falls_back_to_keyword_when_hybrid_fails(monkeypatch):
    retriever = _Retriever(error=RuntimeError("no embedder"))
    monkeypatch.setattr(main, "_ai_pipeline",
                        SimpleNamespace(deps=SimpleNamespace(retriever=retriever)))

    class _Legacy:
        def __init__(self):
            self.calls = []

        def retrieve(self, query, top_k):
            self.calls.append(query)
            return ["keyword-hit"]

    legacy = _Legacy()
    monkeypatch.setattr(main, "_rag", legacy)

    assert main._retrieve_sources("سؤال", "ar") == ["keyword-hit"]
    assert legacy.calls == ["سؤال"]


def test_health_documents_active_retrieval_mode(client):
    body = client.get("/health").json()

    assert body["retrieval_mode"] in {"hybrid_rrf", "keyword_fallback"}
    assert body["retrieval"]["primary"] == "hybrid_rrf"
    assert body["retrieval"]["fallback"] == "keyword"
    assert body["pending_thresholds"]
