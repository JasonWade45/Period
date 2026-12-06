"""تدوير مفتاح SQLCipher باستخدام PRAGMA rekey.

الاستخدام:
  DB_ENCRYPTION_KEY=<old> NEW_DB_ENCRYPTION_KEY=<new> python tools/rotate_db_key.py --db data/cyclecare.db [--dry-run]

- dry-run: يتحقق فقط (يفتح بالمفتاح القديم، integrity_check) ثم يخرج.
- التنفيذ: نسخة احتياطية إلزامية (مشفرة بالمفتاح القديم) ثم PRAGMA rekey.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlcipher3 import dbapi2 as sqlcipher


def _conn(path: Path, key: str):
    c = sqlcipher.connect(str(path))
    c.execute("PRAGMA key = '" + key.replace("'", "''") + "'")
    c.execute("SELECT 1")
    return c


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="data/cyclecare.db")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    db = Path(args.db)
    old_key = (os.environ.get("DB_ENCRYPTION_KEY") or "").strip()
    new_key = (os.environ.get("NEW_DB_ENCRYPTION_KEY") or "").strip()
    if len(old_key) < 32 or len(new_key) < 32:
        print("DB_ENCRYPTION_KEY and NEW_DB_ENCRYPTION_KEY must be >= 32 chars")
        return 2
    if not db.exists():
        print("missing db:", db)
        return 2
    c = _conn(db, old_key)
    integrity = c.execute("PRAGMA integrity_check").fetchone()
    print("integrity_check:", integrity[0] if integrity else None)
    if args.dry_run:
        c.close()
        print("dry-run ok; no changes")
        return 0
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = db.with_name(f"{db.name}.rekey-{stamp}.bak")
    c.close()
    shutil.copy2(db, backup)
    print("backup:", backup)
    c = _conn(db, old_key)
    c.execute("PRAGMA rekey = '" + new_key.replace("'", "''") + "'")
    c.close()
    print("rekey ok; restart the app with NEW_DB_ENCRYPTION_KEY")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())