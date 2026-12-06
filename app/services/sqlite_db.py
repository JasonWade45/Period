"""مساعد فتح SQLite/SQLCipher — نقطة دخول وحيدة لجميع الاتصالات."""
from __future__ import annotations

import os
import sqlite3
from pathlib import Path

from sqlcipher3 import dbapi2 as sqlcipher

from app.config import settings


def db_encryption_key() -> str:
    key = getattr(settings, "db_encryption_key", "") or os.environ.get("DB_ENCRYPTION_KEY", "")
    key = (key or "").strip()
    if not key:
        raise RuntimeError(
            "DB_ENCRYPTION_KEY is required (no default). Set it in .env or environment."
        )
    if len(key) < 32:
        raise RuntimeError(
            "DB_ENCRYPTION_KEY must be at least 32 characters (no default)."
        )
    return key


def _pragma_key_sql(key: str) -> str:
    return "PRAGMA key = '" + key.replace("'", "''") + "'"


def connect(path: Path | str, *, timeout: int = 10, check_same_thread: bool = True) -> "sqlcipher.Connection":
    """فتح قاعدة SQLCipher مع ضبط المفتاح. يُستخدم من Store و migrations و audit و tools."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlcipher.connect(str(p), timeout=timeout, check_same_thread=check_same_thread)
    # PRAGMA key must be the first statement on the connection.
    conn.execute(_pragma_key_sql(db_encryption_key()))
    # تأكيد أن المفتاح صحيح (SELECT 1 يُطلق خطأ إن كان خاطئًا)
    conn.execute("SELECT 1")
    conn.row_factory = lambda cursor, row: {d[0]: row[i] for i, d in enumerate(cursor.description)}
    return conn


def raw_sqlite_connect(path: Path | str, **kw):
    """فتح sqlite3 عادي (للنسخ الاحتياطي/الترحيل من قاعدة قديمة) — لا يضبط مفتاح."""
    return sqlite3.connect(str(path), **kw)