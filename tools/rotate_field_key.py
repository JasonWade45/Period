"""أداة تدوير مفتاح تشفير الأعمدة (FIELD_ENCRYPTION_KEY).

الاستخدام:
    OLD_KEY=... NEW_KEY=... python tools/rotate_field_key.py --input data.jsonl --output data.new.jsonl

يقوم بفك تشفير القيم (بالمفتاح القديم) وإعادة تشفيرها (بالمفتاح الجديد).
--dry-run: يعرض عدد القيم دون كتابة.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services import field_crypto as fc


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--field", default="note", help="اسم الحقل المراد تدويره")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    old = os.environ.get("OLD_KEY", "").strip()
    new = os.environ.get("NEW_KEY", "").strip()
    if not old or not new:
        print("Set OLD_KEY and NEW_KEY env vars.", file=sys.stderr)
        return 2

    inp = Path(args.input)
    out = Path(args.output)
    n = 0
    rows = []
    for line in inp.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        obj = json.loads(line)
        val = obj.get(args.field)
        if isinstance(val, str) and fc.is_encrypted(val):
            plain = fc.decrypt(val, key=old)
            obj[args.field] = fc.encrypt(plain, key=new)
            n += 1
        rows.append(obj)

    print(f"rotated {n} values")
    if args.dry_run:
        return 0
    out.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())