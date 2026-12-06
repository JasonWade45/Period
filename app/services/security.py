"""المصادقة وتحديد معدّل الطلبات.

قرارات أمنية مقصودة:
1) تحديد المعدّل **لا يُطبَّق** على الرسائل التي يُفعّل فيها فلتر الطوارئ. منع
   طلب طوارئ بسبب حصة استهلاك أسوأ من عدم وجود تحديد أصلًا. المكسب الأمني من
   تحديد المعدّل (حماية حصة المزوّد) لا يستحق مخاطرة بسلامة مستخدمة.
2) المصادقة اختيارية: إن كانت API_KEY فارغة فالتطبيق مفتوح (للتطوير المحلي
   فقط) ويُطبع تحذير عند الإقلاع. أي نشر حقيقي يجب أن يضبطها.
3) لا نخزّن مفتاح المستخدمة في السجلات، بل بصمة مختصرة عند الحاجة للتدقيق.
"""
from __future__ import annotations

import hashlib
import threading
import time
from collections import deque
from dataclasses import dataclass

from fastapi import Header, HTTPException

from ..config import settings


def key_fingerprint(value: str) -> str:
    """بصمة غير عكوسة لمعرّف الجهاز/المفتاح — للتدقيق دون تخزين القيمة."""
    if not value or not value.strip():
        return ""
    return hashlib.sha256(value.strip().encode("utf-8")).hexdigest()[:12]


def check_api_key(x_api_key: str | None) -> None:
    """يتحقّق من المفتاح إن كان مضبوطًا في البيئة."""
    if not settings.api_key:
        return  # وضع التطوير: مفتوح
    if not x_api_key or not _constant_time_equal(x_api_key, settings.api_key):
        raise HTTPException(status_code=401, detail="مفتاح API غير صحيح أو مفقود")


def _constant_time_equal(a: str, b: str) -> bool:
    import hmac
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


async def api_key_header(x_api_key: str | None = Header(default=None)) -> None:
    """اعتماد FastAPI لجميع مسارات /v1 ما عدا الطوارئ (انظر chat)."""
    check_api_key(x_api_key)


@dataclass
class RateLimitDecision:
    allowed: bool
    retry_after_seconds: int = 0
    remaining: int = 0


class RateLimiter:
    """نافذة زمنية منزلقة بسيطة في الذاكرة (لكل عملية).

    كافية لعملية واحدة؛ أي نشر بعدة عمّال (workers) يحتاج مخزنًا مشتركًا
    (Redis) وإلا صار الحد الفعلي مضاعفًا بعدد العمال.
    """

    def __init__(self, limit: int, window_seconds: int):
        self.limit = max(1, limit)
        self.window = max(1, window_seconds)
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, identity: str, now: float | None = None) -> RateLimitDecision:
        current = time.monotonic() if now is None else now
        cutoff = current - self.window
        with self._lock:
            if len(self._hits) > 2048:
                stale = [
                    k for k, q in self._hits.items()
                    if not q or q[-1] <= cutoff
                ]
                for k in stale:
                    self._hits.pop(k, None)
            bucket = self._hits.setdefault(identity, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry = max(1, int(bucket[0] + self.window - current) + 1)
                return RateLimitDecision(False, retry_after_seconds=retry, remaining=0)
            bucket.append(current)
            return RateLimitDecision(True, remaining=self.limit - len(bucket))

    def reset(self, identity: str | None = None) -> None:
        with self._lock:
            if identity is None:
                self._hits.clear()
            else:
                self._hits.pop(identity, None)


def _make_limiter() -> RateLimiter:
    """يختار limiter مشتركًا (Redis) إن كان REDIS_URL مضبوطًا وredis مثبّتًا،
    وإلا in-memory (للتطوير/عملية واحدة). بند 7/33."""
    url = (settings.redis_url or "").strip()
    if url:
        try:
            import redis  # type: ignore
            client = redis.Redis.from_url(url, decode_responses=True)
            client.ping()
            return RedisRateLimiter(client, settings.rate_limit_requests,
                                    settings.rate_limit_window_seconds)
        except Exception:
            pass  # fallback to in-memory
    return RateLimiter(settings.rate_limit_requests, settings.rate_limit_window_seconds)


class RedisRateLimiter:
    """نافذة منزلقة مشتركة عبر Redis (ZSET). fallback in-memory عند الفشل."""

    def __init__(self, client, limit: int, window_seconds: int):
        self.client = client
        self.limit = max(1, limit)
        self.window = max(1, window_seconds)
        self._fallback = RateLimiter(limit, window_seconds)

    def check(self, identity: str, now: float | None = None) -> RateLimitDecision:
        import time as _t
        current = _t.time() if now is None else now
        key = f"rl:{identity}"
        try:
            pipe = self.client.pipeline()
            pipe.zremrangebyscore(key, 0, current - self.window)
            pipe.zcard(key)
            pipe.zadd(key, {str(current): current})
            pipe.expire(key, self.window + 1)
            _, count, _, _ = pipe.execute()
            if count >= self.limit:
                # أزل الإضافة (تجاوز الحد)
                self.client.zrem(key, str(current))
                return RateLimitDecision(False, retry_after_seconds=1, remaining=0)
            return RateLimitDecision(True, remaining=self.limit - (count + 1))
        except Exception:
            return self._fallback.check(identity, now=now)

    def reset(self, identity: str | None = None) -> None:
        try:
            if identity is None:
                return
            self.client.delete(f"rl:{identity}")
        except Exception:
            self._fallback.reset(identity)


limiter = _make_limiter()


class LoginThrottle:
    """حماية من تخمين كلمة المرور: تُحسب المحاولات **الفاشلة** فقط.

    الفرق عن `RateLimiter` مقصود: مستخدمة تُدخل كلمة المرور مرة واحدة يوميًا
    لا تُعاقب، بينما تكرار التخمين الخاطئ على نفس الحساب يُبطَّأ تدريجيًا.
    """

    def __init__(self, max_failures: int = 10, window_seconds: int = 900):
        self.max_failures = max(1, max_failures)
        self.window = max(1, window_seconds)
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _bucket(self, identity: str, current: float) -> deque[float]:
        cutoff = current - self.window
        bucket = self._failures.setdefault(identity, deque())
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        return bucket

    def blocked_for(self, identity: str, now: float | None = None) -> int:
        """ثواني الانتظار إن كان الحساب محجوبًا مؤقتًا، وإلا صفر."""
        current = time.monotonic() if now is None else now
        with self._lock:
            bucket = self._bucket(identity, current)
            if len(bucket) < self.max_failures:
                return 0
            return max(1, int(bucket[0] + self.window - current) + 1)

    def record_failure(self, identity: str, now: float | None = None) -> None:
        current = time.monotonic() if now is None else now
        with self._lock:
            if len(self._failures) > 2048:
                stale = [k for k, q in self._failures.items()
                         if not q or q[-1] <= current - self.window]
                for k in stale:
                    self._failures.pop(k, None)
            self._bucket(identity, current).append(current)

    def reset(self, identity: str) -> None:
        with self._lock:
            self._failures.pop(identity, None)

    def reset_all(self) -> None:
        """تفريغ كامل — للاختبارات وللصيانة عند إعادة التشغيل."""
        with self._lock:
            self._failures.clear()


login_throttle = LoginThrottle()
