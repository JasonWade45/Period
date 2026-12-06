from __future__ import annotations

import time
from typing import Protocol, runtime_checkable

from groq import Groq

from ..config import settings


@runtime_checkable
class LLMProvider(Protocol):
    """واجهة موحّدة لمزوّدات النماذج اللغوية (Groq / OpenAI-compatible).

    لا يُثبَّت مزوّد بعينه في خط الأنابيب؛ أي عميل يحقق `complete` يعمل مباشرة.
    """

    def complete(
        self,
        system: str,
        user: str,
        *,
        retry_feedback: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> tuple[str, int]:
        ...


class LLMClient:
    """عميل Groq (أو أي endpoint متوافق مع OpenAI عبر base_url).

    يقبل تجاوزات (api_key/base_url/model) لتمكين «مفاتيح متعددة» (مطور):
    - GROQ_API_KEY (رئيسي)
    - GROQ_API_KEY_ANALYZE (تحليل المدخلات) — اختياري، يعود للرئيسي
    - GROQ_API_KEY_ORGANIZE (تنظيم الإجابات) — اختياري، يعود للرئيسي
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
    ):
        key = (api_key if api_key is not None else settings.groq_api_key).strip()
        if not key:
            raise RuntimeError("GROQ_API_KEY is not set")
        self.api_key = key
        self.base_url = (base_url if base_url is not None else settings.groq_base_url).strip()
        self.model = (model if model is not None else settings.groq_model).strip()
        self.client = Groq(
            api_key=key,
            base_url=self.base_url,
            max_retries=settings.llm_sdk_max_retries,
        )

    def _create(self, messages: list[dict]) -> tuple[str, int]:
        started = time.monotonic()
        max_attempts = max(1, settings.llm_max_attempts)
        last_error: Exception | None = None
        for attempt in range(max_attempts):
            try:
                resp = self.client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    temperature=settings.llm_temperature,
                    max_tokens=settings.llm_max_tokens,
                    response_format={"type": "json_object"},
                )
                elapsed = int((time.monotonic() - started) * 1000)
                return resp.choices[0].message.content or "", elapsed
            except Exception as exc:  # noqa: BLE001
                status = getattr(exc, "status_code", None)
                if status in (413, 429) and attempt < max_attempts - 1:
                    last_error = exc
                    time.sleep(max(0.0, settings.llm_retry_backoff_seconds))
                    continue
                raise
        raise last_error  # type: ignore[misc]

    def complete(
        self,
        system: str,
        user: str,
        *,
        retry_feedback: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> tuple[str, int]:
        """يُرجع (نص_الرد, زمن_الاستجابة_ms) مع دعم ذاكرة آخر 6 رسائل منزوعة الهوية."""
        messages: list[dict[str, str]] = [{"role": "system", "content": system}]
        for turn in (history or [])[-6:]:
            role = turn.get("role")
            content = (turn.get("content") or "").strip()
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})

        if retry_feedback:
            messages.append({"role": "user", "content": user})
            messages.append({"role": "assistant", "content": retry_feedback})
            messages.append({
                "role": "user",
                "content": "كان في خطأ في الصيغة. أعيدي الإخراج JSON فقط تصحيحًا، بنفس المحتوى ومعالجة الخطأ المذكور.",
            })
        else:
            messages.append({"role": "user", "content": user})
        return self._create(messages)


def build_llm_client(purpose: str = "main") -> LLMClient | None:
    """يبني عميل LLM للمقصد المطلوب (main/analyze/organize).

    - main: GROQ_API_KEY (أو LLM_API_KEY)
    - analyze: GROQ_API_KEY_ANALYZE → fallback main
    - organize: GROQ_API_KEY_ORGANIZE → fallback main
    يُرجع None إن لم يكن هناك مفتاح (وضع آمن).
    """
    if purpose == "analyze":
        key = settings.groq_api_key_analyze or settings.groq_api_key
    elif purpose == "organize":
        key = settings.groq_api_key_organize or settings.groq_api_key
    else:
        key = settings.groq_api_key
    if not (key or "").strip():
        return None
    return LLMClient(api_key=key)
