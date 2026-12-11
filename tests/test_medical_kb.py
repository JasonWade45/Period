"""المستندات الطبية في `kb/knowledge/medical/`: صحة التنسيق والاستيراد والاسترجاع.

الهدفان الأساسيان:
1. لا مستند بلا مصدر موثوق (جهة + رابط + تاريخ قراءة) وبلا جملة التنبيه.
2. بعد الاستيراد، البحث الدلالي/الهجين يرجّع المستندات الجديدة لأسئلة مثل
   «علامات الخطر في النزيف» و«تكيس المبايض».

المستندات مسودات: البحث يمرّ بـ`allow_draft=True` (المسار التجريبي الداخلي)،
لأن الاسترجاع الإنتاجي لا يعرض إلا المقاطع المعتمدة طبيًا.
"""
from __future__ import annotations

import pytest

from app.kb.embedding import DeterministicLocalEmbedder
from app.kb.medical_docs import DISCLAIMER, load_medical_docs
from app.kb.retrieval import HybridRetriever, producible_statuses
from app.kb.schemas import ChunkStatus
from app.kb.store import SqliteKbStore

EXPECTED_DOCS = 14


@pytest.fixture(scope="module")
def docs():
    return load_medical_docs()


@pytest.fixture()
def store(tmp_path, docs):
    from app.kb.pack import ingest_seed_as_drafts, SeedLoad

    kb = SqliteKbStore(tmp_path / "medical_kb.db")
    seed = SeedLoad(records=[d.to_record() for d in docs])
    ingest_seed_as_drafts(kb, seed, embedder=DeterministicLocalEmbedder())
    return kb


def test_every_topic_has_one_document(docs):
    assert len(docs) == EXPECTED_DOCS
    assert len({d.id for d in docs}) == EXPECTED_DOCS


def test_documents_carry_sources_and_disclaimer(docs):
    for doc in docs:
        assert doc.sources, f"{doc.id} بلا مصادر"
        for source in doc.sources:
            assert source["org"] and source["url"].startswith("http")
            assert source["read_at"] == "2026-12-11"
        assert DISCLAIMER in doc.body
        assert doc.meta["status"] == "draft_unreviewed"
        assert doc.meta["authored_by"] == "ai_draft"


def test_ingested_documents_are_unreviewed_drafts(store, docs):
    chunks = store.list_chunks([ChunkStatus.DRAFT_UNREVIEWED])
    assert len(chunks) == EXPECTED_DOCS
    assert all(c.authored_by == "ai_draft" for c in chunks)
    assert all(c.reviewed_by == "" for c in chunks)
    assert all(c.source_refs_to_verify for c in chunks)


def test_search_returns_the_new_documents(store):
    retriever = HybridRetriever(store, DeterministicLocalEmbedder(), allow_draft=True)
    cases = {
        "علامات الخطر في النزيف": "kb-med-danger-signs",
        "تكيس المبايض": "kb-med-pcos",
    }
    for query, expected_id in cases.items():
        result = retriever.retrieve(query, language="ar", top_k=5)
        ids = [c.id for c in result.chunks]
        assert expected_id in ids, f"«{query}» لم يُرجع {expected_id}: {ids}"


def test_new_documents_are_not_producible_by_default(store):
    """المسودات لا تظهر في المسار الإنتاجي حتى تعتمدها طبيبة."""
    assert producible_statuses(allow_draft=False) == [ChunkStatus.APPROVED]
    assert store.list_chunks(producible_statuses(allow_draft=False)) == []
