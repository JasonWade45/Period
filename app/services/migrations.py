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
import hashlib
import os
import shutil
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
    pk_map = {"profiles": "user_key"}
    for table, cols in tables_cols.items():
        pk = pk_map.get(table, "id")
        try:
            rows = conn.execute(
                f"SELECT {pk}, {', '.join(cols)} FROM {table}"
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
                    f"UPDATE {table} SET {set_clause} WHERE {pk} = ?",
                    [*updates.values(), r[pk]],
                )


def _encrypt_database_sqlcipher(conn: sqlite3.Connection) -> None:
    """ترحيل v4: no-op at SQL level — التشفير تم على مستوى الملف (ensure_encrypted_db).

    يُسجَّل فقط لإثبات أن قاعدة البيانات مشفرة بالكامل (SQLCipher).
    """
    return None


def ensure_encrypted_db(db_path: Path | str) -> None:
    """ضمان أن ملف قاعدة البيانات مشفر (SQLCipher) — ترحيل v4 على مستوى الملف.

    - إن لم يكن الملف موجودًا: لا شيء (ستُنشأ مشفرة لاحقًا).
    - إن فُتح بالـ key: done.
    - إن كان plaintext SQLite: backup *.pre-v4*.bak (محتفظ بها)، إنشاء نسخة
      مشفرة، التحقق من counts + checksum عينة + integrity_check، ثم swap ذري.
    - إن لم يكن plaintext (مشفر/خاطئ/تالف): خطأ واضح، الأصل سليم.
    """
    from .sqlite_db import connect as sql_connect, db_encryption_key, raw_sqlite_connect

    path = Path(db_path)
    if not path.exists():
        return
    key = db_encryption_key()
    # Try opening as encrypted.
    try:
        c = sql_connect(path)
        # Read an encrypted page to actually verify the key (SELECT 1 may not
        # touch storage and could pass with a wrong key).
        c.execute("SELECT COUNT(*) FROM sqlite_master")
        c.close()
        return
    except Exception:
        pass

    # Distinguish real plaintext from encrypted/wrong-key/corrupt files to avoid
    # destroying data by treating a wrong-key DB as plaintext.
    try:
        header = path.read_bytes()[:16]
    except OSError as exc:
        raise RuntimeError(f"cannot read db file: {exc}") from exc
    if header != b"SQLite format 3\x00":
        raise RuntimeError(
            "database is not plaintext SQLite and could not be opened with "
            "DB_ENCRYPTION_KEY (wrong key or corrupt file); original left untouched."
        )

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_path = path.with_name(f"{path.name}.pre-v4.bak")
    if backup_path.exists():
        backup_path = path.with_name(f"{path.name}.pre-v4-{stamp}.bak")

    # checkpoint WAL into the main file before copying (must succeed)
    try:
        _c = raw_sqlite_connect(path)
        _c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        _c.commit()
        _c.close()
    except Exception as exc:
        raise RuntimeError(f"wal checkpoint failed; original left untouched: {exc}") from exc

    if not backup_path.exists():
        shutil.copy2(path, backup_path)

    # remove sidecars before building the encrypted copy
    for suf in ("-wal", "-shm", "-journal"):
        side = Path(str(path) + suf)
        if side.exists():
            try:
                side.unlink()
            except OSError:
                pass

    tmp = path.with_name(path.name + ".v4tmp")
    if tmp.exists():
        try:
            tmp.unlink()
        except OSError:
            pass
    src = dst = None
    try:
        src = raw_sqlite_connect(path)
        src.row_factory = sqlite3.Row
        dst = sql_connect(tmp)
        dst.row_factory = None

        # Create tables first (indexes/views/triggers after data).
        table_sqls = [r[0] for r in src.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL "
            "AND name NOT LIKE 'sqlite_%'"
        ).fetchall()]
        for sql in table_sqls:
            dst.execute(sql)
        dst.executescript(LEDGER_SQL)

        tables = [r[0] for r in src.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        ).fetchall()]

        for t in tables:
            cols = [r[1] for r in src.execute(f'PRAGMA table_info("{t}")').fetchall()]
            if not cols:
                continue
            col_list = ", ".join(f'"{c}"' for c in cols)
            rows = src.execute(f"SELECT {col_list} FROM \"{t}\"").fetchall()
            placeholders = ",".join("?" * len(cols))
            dst.executemany(
                f'INSERT INTO "{t}" ({col_list}) VALUES ({placeholders})',
                [tuple(r[c] for c in cols) for r in rows],
            )

        # preserve AUTOINCREMENT counters
        try:
            for name, seq in src.execute("SELECT name, seq FROM sqlite_sequence").fetchall():
                dst.execute("INSERT OR REPLACE INTO sqlite_sequence(name, seq) VALUES (?, ?)", (name, seq))
        except sqlite3.OperationalError:
            pass

        dst.commit()

        # verify counts + sample checksum
        for t in tables:
            c1 = src.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
            c2 = dst.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
            if c1 != c2:
                raise RuntimeError(f"row count mismatch for {t}: {c1} vs {c2}")
            try:
                s1 = src.execute(f'SELECT * FROM "{t}" ORDER BY rowid LIMIT 50').fetchall()
                s2 = dst.execute(f'SELECT * FROM "{t}" ORDER BY rowid LIMIT 50').fetchall()
            except Exception:
                try:
                    s1 = src.execute(f'SELECT * FROM "{t}" LIMIT 50').fetchall()
                    s2 = dst.execute(f'SELECT * FROM "{t}" LIMIT 50').fetchall()
                except Exception:
                    continue
            h1 = hashlib.sha256(repr([tuple(r) for r in s1]).encode()).hexdigest()
            h2 = hashlib.sha256(repr([tuple(r) for r in s2]).encode()).hexdigest()
            if h1 != h2:
                raise RuntimeError(f"sample checksum mismatch for {t}")

        integrity = dst.execute("PRAGMA integrity_check").fetchone()
        if not (integrity and integrity[0] == "ok"):
            raise RuntimeError(f"integrity_check failed: {integrity}")

        # indexes / views / triggers after data
        other_sqls = [r[0] for r in src.execute(
            "SELECT sql FROM sqlite_master WHERE type IN ('index','view','trigger') "
            "AND sql IS NOT NULL"
        ).fetchall()]
        for sql in other_sqls:
            dst.execute(sql)
        dst.commit()
    except Exception as exc:
        try:
            if dst is not None:
                dst.close()
        except Exception:
            pass
        try:
            if src is not None:
                src.close()
        except Exception:
            pass
        for p in (tmp, Path(str(tmp) + "-wal"), Path(str(tmp) + "-shm"), Path(str(tmp) + "-journal")):
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass
        raise RuntimeError(f"SQLCipher migration v4 failed; original left untouched: {exc}") from exc

    src.close()
    dst.close()
    try:
        os.replace(tmp, path)
    except OSError as exc:
        # Do not delete the original; keep tmp for retry.
        raise RuntimeError(f"swap failed; original left untouched, tmp={tmp}: {exc}") from exc

    # Ensure no stale plaintext sidecars remain next to the encrypted file.
    for suf in ("-wal", "-shm", "-journal"):
        side = Path(str(path) + suf)
        if side.exists():
            try:
                side.unlink()
            except OSError:
                pass


MIGRATIONS: tuple[Migration, ...] = (
    Migration(1, "baseline_schema", _baseline_schema),
    Migration(2, "legacy_column_upgrade", _legacy_column_upgrade),
    Migration(3, "encrypt_existing_rows", _encrypt_existing_rows),
    Migration(4, "encrypt_database_sqlcipher", _encrypt_database_sqlcipher),
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def applied_versions(conn: sqlite3.Connection) -> set[int]:
    conn.execute(LEDGER_SQL)
    rows = conn.execute("SELECT version FROM schema_migrations").fetchall()
    out = set()
    for r in rows:
        v = r["version"] if isinstance(r, dict) else (r["version"] if hasattr(r, "keys") else r[0])
        out.add(int(v))
    return out


def _has_user_tables(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table'"
        " AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations'"
    ).fetchone()
    if isinstance(row, dict):
        val = next(iter(row.values()))
    else:
        val = row[0]
    return bool(val)


def backup_database(conn: sqlite3.Connection, db_path: Path,
                    target_version: int) -> Path | None:
    """نسخة احتياطية متسقة (SQLite backup API) قبل الترحيل — لا تُلغي الترحيل."""
    if not db_path.exists() or not _has_user_tables(conn):
        return None
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_path = db_path.with_name(
        f"{db_path.name}.pre-v{target_version}-{stamp}.bak")
    try:
        from .sqlite_db import connect as sql_connect
        backup_conn = sql_connect(backup_path)
        try:
            conn.backup(backup_conn)
            backup_conn.commit()
        finally:
            backup_conn.close()
    except Exception:  # pragma: no cover — لا نُسقط الإقلاع لفشل نسخ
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
    from .sqlite_db import connect as sql_connect
    ensure_encrypted_db(db_path)
    with sql_connect(db_path) as conn:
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
    ensure_encrypted_db(target)
    from .sqlite_db import connect as sql_connect
    with sql_connect(target) as conn:
        summary = apply_migrations(conn, target, backup=not args.no_backup)
    print(summary)
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(_main(sys.argv[1:]))