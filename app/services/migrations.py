"""نظام ترحيل مُرقّم لقاعدة البيانات الرئيسية (SQLite).

قبل هذا الملف كان كل تغيير في المخطط يمرّ بدالة `_ensure_migrated` تُعيد فحص
الأعمدة في كل إقلاع: لا سجل لما نُفّذ، ولا نسخة احتياطية قبل التغيير، ولا
طريقة لمعرفة إصدار قاعدة البيانات. هنا:

- جدول `schema_migrations` يسجّل ما نُفّذ فعلًا.
- كل ترحيل له رقم واسم، ويُطبَّق مرة واحدة فقط.
- **نسخة احتياطية تلقائية قبل أي ترحيل** على قاعدة قائمة فيها بيانات.
- التنفيذ في معاملة واحدة لكل ترحيل: فشل ترحيل لا يترك نصف مخطط.
- واجهة سطر أوامر: `python -m app.services.migrations --db data/cyclecare.db`.

قاعدة المعرفة (PostgreSQL) لها ملفاتها في `migrations/` ولا تُدار من هنا.
"""
from __future__ import annotations

import argparse
import sqlite3
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

MigrationApply = Callable[[sqlite3.Connection], None]

LEDGER_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
);
"""


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    apply: MigrationApply


def _baseline_schema(conn: sqlite3.Connection) -> None:
    """المخطط الأساسي الكامل (كل الجداول والفهارس) — CREATE IF NOT EXISTS."""
    from .store import SCHEMA

    conn.executescript(SCHEMA)


def _legacy_column_upgrade(conn: sqlite3.Connection) -> None:
    """ترقية أعمدة قواعد البيانات المنشأة قبل نظام الترقيم."""
    from .store import Store

    Store._ensure_migrated(conn)


def _encrypt_existing_rows(conn: sqlite3.Connection) -> None:
    """ترحيل v3: تشفير الصفوف الموجودة (at rest) بمفتاح FIELD_ENCRYPTION_KEY."""
    from . import field_crypto as fc

    if conn.row_factory is None:
        conn.row_factory = sqlite3.Row

    tables_cols = {
        "profiles": ["age_band", "last_period_start", "cycle_len_typical",
                    "cycle_len_variation", "pregnancy_status", "contraception",
                    "diagnosed_conditions_json", "medications_json",
                    "meds_affecting_bleeding_json", "family_bleeding",
                    "answered_json", "skipped_json"],
        "daily_logs": ["medications", "note"],
        "symptom_logs": ["note"],
        "symptoms": ["note"],
    }
    for table, cols in tables_cols.items():
        try:
            rows = conn.execute(
                f"SELECT id, {', '.join(cols)} FROM {table}"
            ).fetchall()
        except sqlite3.OperationalError:
            continue
        for r in rows:
            updates: dict = {}
            for c in cols:
                v = r[c]
                if isinstance(v, str) and v and not fc.is_encrypted(v):
                    updates[c] = fc.encrypt(v)
            if updates:
                set_clause = ", ".join(f"{c} = ?" for c in updates)
                conn.execute(
                    f"UPDATE {table} SET {set_clause} WHERE id = ?",
                    [*updates.values(), r["id"]],
                )


MIGRATIONS: tuple[Migration, ...] = (
    Migration(1, "baseline_schema", _baseline_schema),
    Migration(2, "legacy_column_upgrade", _legacy_column_upgrade),
    Migration(3, "encrypt_existing_rows", _encrypt_existing_rows),
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def applied_versions(conn: sqlite3.Connection) -> set[int]:
    conn.execute(LEDGER_SQL)
    return {int(r[0]) for r in conn.execute("SELECT version FROM schema_migrations")}


def _has_user_tables(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table'"
        " AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations'"
    ).fetchone()
    return bool(row and row[0])


def backup_database(conn: sqlite3.Connection, db_path: Path,
                    target_version: int) -> Path | None:
    """نسخة احتياطية متسقة (SQLite backup API) قبل الترحيل — لا تُلغي الترحيل."""
    if not db_path.exists() or not _has_user_tables(conn):
        return None
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_path = db_path.with_name(
        f"{db_path.name}.pre-v{target_version}-{stamp}.bak")
    try:
        with sqlite3.connect(backup_path) as backup:
            conn.backup(backup)
    except sqlite3.Error:  # pragma: no cover — لا نُسقط الإقلاع لفشل نسخ
        return None
    return backup_path


def pending(conn: sqlite3.Connection) -> list[Migration]:
    done = applied_versions(conn)
    return [m for m in MIGRATIONS if m.version not in done]


def apply_migrations(conn: sqlite3.Connection, db_path: Path | str,
                     *, backup: bool = True) -> dict:
    """يطبّق الترحيلات المعلّقة بالترتيب ويُرجع ملخصًا قابلًا للفحص."""
    path = Path(db_path)
    todo = pending(conn)
    result: dict = {
        "from_version": max(applied_versions(conn), default=0),
        "applied": [],
        "backup": "",
    }
    if not todo:
        return result

    if backup:
        created = backup_database(conn, path, todo[-1].version)
        if created is not None:
            result["backup"] = str(created)

    for migration in todo:
        try:
            migration.apply(conn)
            conn.execute(
                "INSERT INTO schema_migrations (version, name, applied_at)"
                " VALUES (?, ?, ?)",
                (migration.version, migration.name, _now()),
            )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        result["applied"].append(migration.version)
    result["to_version"] = max(applied_versions(conn), default=0)
    return result


def current_version(db_path: Path | str) -> int:
    with sqlite3.connect(db_path) as conn:
        return max(applied_versions(conn), default=0)


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ترحيل قاعدة بيانات CycleCare")
    parser.add_argument("--db", default="data/cyclecare.db",
                        help="مسار قاعدة البيانات (افتراضي: data/cyclecare.db)")
    parser.add_argument("--no-backup", action="store_true",
                        help="بلا نسخة احتياطية (غير مستحسن)")
    args = parser.parse_args(argv)
    target = Path(args.db)
    target.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(target) as conn:
        summary = apply_migrations(conn, target, backup=not args.no_backup)
    print(summary)
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(_main(sys.argv[1:]))
