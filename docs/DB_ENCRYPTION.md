# تشفير قاعدة البيانات (SQLCipher)

## المتطلبات
- `sqlcipher3==0.6.5` (Windows wheel مثبّت؛ SQLCipher 4.20.0 community).
- `DB_ENCRYPTION_KEY` إلزامي، لا قيمة افتراضية، ولا يقل عن 32 حرفًا.

## الإعداد
1. أنشئي مفتاحًا قويًا (32+ حرفًا):
   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
2. ضعيه في `.env` (غير مُتتبَّع في git) أو في مدير أسرار النشر:
   ```
   DB_ENCRYPTION_KEY=...
   FIELD_ENCRYPTION_KEY=...   # منفصل: تشفير الأعمدة
   ```
3. أعد تشغيل التطبيق. أول إقلاع يحوّل `data/cyclecare.db` إلى SQLCipher تلقائيًا (migration v4).

## أين يُخزَّن المفتاح
- `.env` محليًا (صلاحيات 0600 إن أمكن)، أو Secrets في منصة النشر.
- **لا** يُسجَّل في السجلات، ولا يُوضع في URLs، ولا يُرفع إلى git.
- المفتاح غير موجود في قاعدة البيانات أو النسخ الاحتياطية بشكل صريح.

## النسخ الاحتياطي والاستعادة
- نسخة ما قبل v4: `data/cyclecare.db.pre-v4.bak` (نصّ صريح — احذفيها يدويًا بعد التحقق).
- النسخ التي يُنشئها التطبيق بعد v4 مشفّرة بنفس المفتاح.
- الاستعادة: أوقفي التطبيق، استبدلي `data/cyclecare.db` بالنسخة، ثم شغّليه بالمفتاح الصحيح.

## التدوير
```bash
DB_ENCRYPTION_KEY=<old> NEW_DB_ENCRYPTION_KEY=<new> python tools/rotate_db_key.py --db data/cyclecare.db --dry-run
DB_ENCRYPTION_KEY=<old> NEW_DB_ENCRYPTION_KEY=<new> python tools/rotate_db_key.py --db data/cyclecare.db
```
ينشئ نسخة احتياطية إلزامية ثم `PRAGMA rekey`.

## ما هو محمي
- **محمي:** ملف `data/cyclecare.db` بالكامل at-rest (جداول، فهارس، WAL)، بما فيه القيم الرقمية (scores, counts, تواريخ، booleans).
- **محمي إضافيًا:** الأعمدة النصية الحساسة عبر `FIELD_ENCRYPTION_KEY` (defense in depth).
- **غير محمي:** الوصول أثناء تشغيل التطبيق (المفتاح في الذاكرة)، النسخ `.pre-v4.bak` القديمة، ملفات التصدير التي تُنشئها المستخدمة، وسجلات JSONL إن وُجدت.
- **غير محمي:** SQLite في الذاكرة/الاستعلامات؛ الحماية at-rest فقط.

## الأعطال
- `DB_ENCRYPTION_KEY is required` أو `must be at least 32 characters`: اضبطي المفتاح.
- `file is not a database`: مفتاح خاطئ أو ملف نصّي.
- فشل migration: يبقى الملف الأصلي كما هو، وتُطبع رسالة واضحة؛ لا حذف تلقائي.
