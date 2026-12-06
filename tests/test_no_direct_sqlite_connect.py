"""حارس: لا اتصال SQLite مباشر خارج المساعد الوحيد (SQLCipher)."""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOWED = {ROOT / "app" / "services" / "sqlite_db.py"}


def test_no_direct_sqlite_connect_in_app_or_tools():
    offenders = []
    for base in (ROOT / "app", ROOT / "tools"):
        for path in base.rglob("*.py"):
            if path in ALLOWED:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            if "sqlite3.connect" in text:
                offenders.append(str(path.relative_to(ROOT)))
    assert not offenders, f"direct sqlite3.connect outside helper: {offenders}"