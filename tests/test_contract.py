"""اختبارات العقد (Contract tests): ضمان استقرار واجهة OpenAPI (بند 42)."""

from __future__ import annotations


def test_openapi_schema_available_and_has_core_paths(client):
    """العقد: /openapi.json متاح ويحتوي على مسارات API الأساسية."""
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    schema = resp.json()
    assert "paths" in schema
    paths = schema["paths"]
    # مسارات أساسية يجب أن تبقى ( breaking change إذا حُذفت)
    for p in ("/health", "/v1/chat", "/v1/cycles", "/v1/consents"):
        assert p in paths, f"missing path {p} in OpenAPI schema"


def test_openapi_schema_has_info(client):
    schema = client.get("/openapi.json").json()
    assert "info" in schema
    assert "title" in schema["info"]
    assert "version" in schema["info"]