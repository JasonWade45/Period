"""اختبارات تشفير قاعدة البيانات (SQLCipher) at-rest."""
from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.services.sqlite_db import connect as sql_connect, db_encryption_key


def test_raw_file_is_not_plain_sqlite(tmp_path):
    db = tmp_path / "enc.db"
    Store = None
    from app.services.store import Store
    Store(db)
    raw = db.read_bytes()
    assert b"SQLite format 3" not in raw[:16]


def test_correct_key_opens(tmp_path):
    db = tmp_path / "enc.db"
    from app.services.store import Store
    Store(db)
    conn = sql_connect(db)
    assert conn.execute("SELECT 1").fetchone() is not None
    conn.close()


def test_wrong_key_fails(tmp_path, monkeypatch):
    db = tmp_path / "enc.db"
    from app.services.store import Store
    Store(db)
    import app.services.sqlite_db as mod
    monkeypatch.setattr(mod, "db_encryption_key", lambda: "wrong-key")
    with pytest.raises(Exception):
        sql_connect(db)


def test_migration_preserves_rows(tmp_path):
    # create a plaintext legacy db manually using sqlite3
    legacy = tmp_path / "legacy.db"
    conn = sqlite3.connect(legacy)
    conn.execute("CREATE TABLE cycles (id INTEGER PRIMARY KEY, user_key TEXT, start_date TEXT)")
    conn.execute("INSERT INTO cycles (user_key, start_date) VALUES ('u1','2026-01-01')")
    conn.commit()
    conn.close()
    # simulate legacy by removing schema_migrations? ensure_encrypted handles plaintext
    from app.services.migrations import ensure_encrypted_db
    ensure_encrypted_db(legacy)
    # now open encrypted
    c = sql_connect(legacy)
    n = list(c.execute("SELECT COUNT(*) FROM cycles").fetchone().values())[0]
    assert n == 1
    c.close()
    # backup exists
    assert list(tmp_path.glob("legacy.db.pre-v4*.bak"))