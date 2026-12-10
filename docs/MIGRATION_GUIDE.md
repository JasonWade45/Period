# دليل الترحيل — CycleCare

هذا الدليل موجّه لمن يشغّل نسخة قائمة (بيانات مستخدمات حقيقية) ويرقّيها إلى
هذه النسخة. لا يُنفَّذ أي أمر هنا تلقائيًا في الإنتاج: نفّذيه بنفسك بعد نسخة
احتياطية، وأوقفي الخادم أثناء الترحيل.

## 1) ما الذي تغيّر ويحتاج إجراءً

| التغيير | الأثر على قاعدة قائمة | الإجراء المطلوب |
|---|---|---|
| نظام ترحيل مُرقّم (`schema_migrations`) | لا يمسّ البيانات؛ يضيف جدول سجل | لا شيء — يُطبَّق عند أول إقلاع، مع نسخة احتياطية تلقائية |
| حقل `bleeding_days` | `length_days` باقٍ كاسم قديم (alias) لنسخة واحدة | لا شيء على الخادم؛ حدّثي العملاء تدريجيًا |
| الموافقة `ai_processing` صارت **opt-in** | مستخدمات بلا صفّ موافقة لن يصلن إلى الموديل | أبلغي المستخدمات + أضيفي خيار الموافقة في الإعدادات |
| سجل التدقيق لم يعد يحتوي نصًا | السطور القديمة ما زالت تحتوي `request_excerpt` ونص الرد | شغّلي التقليم (الخطوة 3) |
| حذف البيانات يشمل سجل التدقيق | لا شيء | — |

## 2) نسخة احتياطية وترحيل المخطط

```bash
# 1) أوقفي الخادم (لا كتابة أثناء النسخ)
# 2) نسخة احتياطية يدوية إضافية
cp data/cyclecare.db "data/cyclecare.backup-$(date -u +%Y%m%dT%H%M%SZ).db"

# 3) الترحيل (ينشئ نسخة data/cyclecare.db.pre-vN-*.bak تلقائيًا)
python -m app.services.migrations --db data/cyclecare.db

# 4) تحقّق
python -c "from app.services.migrations import current_version; print(current_version('data/cyclecare.db'))"
```

الترحيلات تُطبَّق مرة واحدة ومسجَّلة في `schema_migrations`. إعادة التشغيل
آمنة (idempotent) ولا تُنشئ نسخًا احتياطية جديدة إن لم يكن هناك ترحيل معلّق.

### التراجع

```bash
# أوقفي الخادم، ثم استبدلي الملف بالنسخة السابقة
cp data/cyclecare.db.pre-v2-*.bak data/cyclecare.db
```

## 3) تنظيف سجل التدقيق (سياسة الاحتفاظ)

الملف القديم يحتوي نصوص رسائل وردود. بعد الترقية:

```bash
# حذف كل ما تجاوز 90 يومًا (AUDIT_RETENTION_DAYS)
python -m app.services.audit --purge

# أو احتفاظ أقصر مرة واحدة (مثال: 30 يومًا)
python -m app.services.audit --purge --days 30

# حذف سطور مستخدمة بعينها (بالطبعة 16 حرفًا المخزّنة في user_id)
python -m app.services.audit --purge-user <fingerprint>
```

- التدوير التلقائي: عند تجاوز `AUDIT_MAX_BYTES` (افتراضي 10MB) يُدوَّر الملف
  إلى `responses.jsonl.1` (ملف واحد فقط).
- الصلاحيات تُضبط على `0600` عند كل كتابة (على الأنظمة التي تدعمها).

## 4) موافقة الذكاء الاصطناعي

- النوع المطلوب: `ai_processing` (ويُقبل `ai_assistant` القديم مؤقتًا).
- بلا موافقة مخزّنة: لا يُستدعى المزوّد الخارجي، ويُعاد رد من
  `answer.consent_required` يشرح كيف تُفعَّل.
- التتبع والرؤى والتنبؤ تعمل كالمعتاد بلا موافقة.
- لإيقاف الشرط كليًا في بيئة داخلية: `REQUIRE_AI_CONSENT=0` (غير مستحسن).

```bash
curl -X PUT "$BASE/v1/consents?user_key=$DEVICE_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"consent_type":"ai_processing","granted":true}'
```

## 5) ما لم يُنفَّذ بعد (يحتاج قرارًا بشريًا)

- **تشفير قاعدة البيانات (SQLCipher v4)**: منفّذ. `DB_ENCRYPTION_KEY` (>=32 حرفًا، بلا default). عند أول إقلاع: نسخة احتياطية `*.pre-v4.bak`، تحويل إلى SQLCipher، تحقق counts/checksum/integrity، swap ذري. فشل = الأصل سليم + خطأ واضح. راجعي `docs/DB_ENCRYPTION.md`.
- **تشفير الأعمدة (FIELD_ENCRYPTION_KEY)**: لا يزال فعّالًا (defense in depth) للأعمدة النصية الحساسة.
- **رمز جهاز في ترويسة بدل `?user_key=` (1.2)**: غير منفّذ. يحتاج إصدار توكن عند أول تشغيل، تخزينه مُهشَّرًا، مسار ترحيل للمستخدمات الحاليات، وإبقاء البديل القديم خلف راية إعداد.
  توكن عند أول تشغيل، تخزينه مُهشَّرًا، مسار ترحيل للمستخدمات الحاليات،
  وإبقاء البديل القديم خلف راية إعداد.
- **الموافقة الطبية على العتبات (2.4)**: كل عتبة `pending_review` حتى توقيع
  الطبيبة؛ القيم لم تُغيَّر.
- **مجموعة الطوارئ (2.1)**: البذرة 84 عبارة (الهدف 300) وتشمل فصحى وعامية
  مصرية وخليجية وإنجليزية؛ Arabizi ما زال ناقصًا ويحتاج مراجعة متحدثة أصلية.
- **مجموعة التقييم (3.4)**: 51 سؤالًا (الهدف 300) — تحتاج أسئلة مراجعات
  محتوى، لا توليدًا آليًا.

## v4 — SQLCipher full-database encryption

- Requires `DB_ENCRYPTION_KEY` (>= 32 chars, no default).
- On first boot: backups `data/cyclecare.db.pre-v4.bak`, converts the DB to SQLCipher, verifies row counts + sample checksums + `PRAGMA integrity_check`, then swaps atomically.
- Failure leaves the original DB untouched and exits with a clear error.
- See `docs/DB_ENCRYPTION.md`.
