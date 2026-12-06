"""نظام ترحيل مُرقّم: سجل الإصدارات، النسخة الاحتياطية، وحفظ البيانات."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from app.services.migrations import (
    MIGRATIONS,
    applied_versions,
    apply_migrations,
    current_version,
    pending,
)
from app.services.store import Store


def _connect(path: Path) -> sqlite3.Connection:
    from app.services.sqlite_db import connect as sql_connect
    return sql_connect(path)


def test_fresh_database_gets_versions_and_tables(tmp_path):
    db = tmp_path / "fresh.db"
    Store(db)

    assert current_version(db) == max(m.version for m in MIGRATIONS)
    with _connect(db) as conn:
        tables = {r["name"] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"cycles", "daily_logs", "consents", "schema_migrations"} <= tables


def test_migrations_are_idempotent(tmp_path):
    db = tmp_path / "twice.db"
    Store(db)
    Store(db)          # إقلاع ثانٍ لا يعيد الترحيل ولا يُنشئ نسخة احتياطية

    with _connect(db) as conn:
        rows = conn.execute("SELECT version FROM schema_migrations").fetchall()
    assert sorted(r["version"] for r in rows) == [m.version for m in MIGRATIONS]
    assert not list(tmp_path.glob("*.bak"))


def test_pending_is_empty_after_upgrade(tmp_path):
    db = tmp_path / "p.db"
    Store(db)
    with _connect(db) as conn:
        assert pending(conn) == []
        assert applied_versions(conn) == {m.version for m in MIGRATIONS}


def test_existing_database_is_backed_up_and_keeps_rows(tmp_path):
    db = tmp_path / "legacy.db"
    Store(db)
    with _connect(db) as conn:
        conn.execute(
            "INSERT INTO cycles (user_key, start_date, length_days, bleeding_days,"
            " derived_from_logs, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ("device-x", "2026-05-01", 5, 5, 0, "2026-05-01T00:00:00Z"),
        )
        conn.commit()
        # نُزيل سجل الإصدارات لمحاكاة قاعدة أُنشئت قبل نظام الترقيم.
        conn.execute("DROP TABLE schema_migrations")
        conn.commit()

    Store(db)          # إقلاع جديد ⇒ ترحيل معلّق ⇒ نسخة احتياطية

    backups = list(tmp_path.glob("legacy.db.pre-v*.bak"))
    assert len(backups) == 1
    with _connect(backups[0]) as conn:
        assert list(conn.execute("SELECT COUNT(*) FROM cycles").fetchone().values())[0] == 1
    with _connect(db) as conn:
        assert list(conn.execute("SELECT COUNT(*) FROM cycles").fetchone().values())[0] == 1


def test_backup_is_skipped_on_empty_database(tmp_path):
    db = tmp_path / "empty.db"
    with _connect(db) as conn:
        summary = apply_migrations(conn, db)
    assert summary["backup"] == ""
    assert summary["to_version"] == max(m.version for m in MIGRATIONS)
