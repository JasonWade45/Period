"""أداة تدوير مفتاح SQLCipher (DB_ENCRYPTION_KEY).

الاستخدام:
  OLD_KEY=... NEW_KEY=... python tools/rotate_db_key.py --db data/cyclecare.db

تُنشئ نسخة مشفرة بالمفتاح الجديد، تتحقق من counts، ثم تستبدل الملف (مع نسخة احتياطية).
"""
from __future__ import annotations

import argparse
import os
import shutil
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.sqlite_db import raw_sqlite_connect


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="data/cyclecare.db")
    args = parser.parse_args()
    db = Path(args.db)
    old_key = os.environ.get("OLD_DB_ENCRYPTION_KEY") or os.environ.get("DB_ENCRYPTION_KEY")
    new_key = os.environ.get("NEW_DB_ENCRYPTION_KEY")
    if not old_key or not new_key:
        print("Set OLD_DB_ENCRYPTION_KEY and NEW_DB_ENCRYPTION_KEY")
        return 2
    from sqlcipher3 import dbapi2 as sqlcipher
    def conn(path, key):
        c = sqlcipher.connect(str(path))
        c.execute("PRAGMA key = '" + key.replace("'", "''") + "'")
        c.execute("SELECT 1")
        c.row_factory = lambda cur, row: {d[0]: row[i] for i, d in enumerate(cur.description)}
        return c
    stamp = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = db.with_name(f"{db.name}.rotate-{stamp}.bak")
    shutil.copy2(db, backup)
    tmp = db.with_name(db.name + ".rotatetmp")
    if tmp.exists():
        tmp.unlink()
    src = conn(db, old_key)
    dst = conn(tmp, new_key)
    # schema
    for sql in [r[0] for r in src.execute("SELECT sql FROM sqlite_master WHERE type IN ('table','index') AND sql IS NOT NULL")]:
        try:
            dst.execute(sql)
        except Exception:
            pass
    # data
    tables = [r["name"] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
    for t in tables:
        cols = [r["name"] for r in src.execute(f"PRAGMA table_info({t})")]
        rows = src.execute(f"SELECT {', '.join(cols)} FROM {t}").fetchall()
        ph = ",".join("?" * len(cols))
        dst.executemany(f"INSERT INTO {t} ({', '.join(cols)}) VALUES ({ph})", [tuple(r[c] for c in cols) for r in rows])
    dst.commit()
    for t in tables:
        c1 = list(src.execute(f"SELECT COUNT(*) FROM {t}").fetchone().values())[0]
        c2 = list(dst.execute(f"SELECT COUNT(*) FROM {t}").fetchone().values())[0]
        assert c1 == c2, (t, c1, c2)
    src.close()
    dst.close()
    os.replace(tmp, db)
    print("rotated; backup:", backup)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())