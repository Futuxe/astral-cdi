"""Control inference effort and honor NVIDIA backoff on a single configured route."""
from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import math
import re
import threading
import time
from urllib.parse import urlparse

import httpx

LIGHTNING = "nvidia/nemotron-3.5-lightning-30b-a3b"
_DEEP = re.compile(
    r"^\s*(?:please\s+)?(?:think carefully|think this through|think harder|deep dive|"
    r"reason through|walk me through|analy[sz]e in depth)\b", re.I
)


def wants_depth(text: str) -> bool:
    return bool(_DEEP.match(text))


def tune(url: str, body: dict) -> None:
    """NIM Lightning has explicit reasoning controls, different from a router."""
    if urlparse(url).hostname != "integrate.api.nvidia.com" or body.get("model") != LIGHTNING:
        return
    effort = str(body.pop("reasoning_effort", "none")).lower()
    budget = {"low": 256, "medium": 768, "high": 1536}.get(effort, 0)
    body["chat_template_kwargs"] = {"enable_thinking": bool(budget)}
    if budget:
        body["reasoning_budget"] = budget
        body["max_tokens"] = max(body.get("max_tokens", 0), budget + 700)


class NvidiaBackoff:
    """Track temporary per-model limits without retaining any API keys or prompts."""
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._until: dict[str, float] = {}
        self._lock = threading.Lock()

    def check(self, url: str, model: str) -> None:
        if urlparse(url).hostname != "integrate.api.nvidia.com":
            return
        with self._lock:
            wait = self._until.get(model, 0) - self._clock()
            if wait <= 0:
                self._until.pop(model, None)
                return
        # Route through the same local fallback path as an actual 429.
        request = httpx.Request("POST", url)
        response = httpx.Response(429, request=request, headers={"Retry-After": str(math.ceil(wait))})
        response.extensions["astral_backoff"] = True
        response.raise_for_status()

    def record(self, url: str, model: str, exc: Exception) -> bool:
        if (urlparse(url).hostname != "integrate.api.nvidia.com"
                or not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code != 429):
            return False
        if exc.response.extensions.get("astral_backoff"):
            return True
        value = exc.response.headers.get("Retry-After", "").strip()
        try:
            if value.isascii() and value.isdigit():
                delay = float(int(value))
            else:
                delay = (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()
        except (ValueError, TypeError, OverflowError):
            delay = 15
        with self._lock:
            self._until[model] = max(self._until.get(model, 0), self._clock() + max(1, delay))
        return True
