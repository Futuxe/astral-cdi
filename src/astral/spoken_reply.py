"""Incremental, plain-speech playback for the Windows tray."""
from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable

# Require a word after the boundary. This keeps the final spoken question in
# reserve until the server can attach its single-use confirmation, if any.
_BOUNDARY = re.compile(r'(?<=[.!?…])["”’)]*\s+(?=\S)')
_ABBREV = re.compile(r"\b(?:mr|mrs|ms|dr|prof|etc|vs|e\.g|i\.e|[A-Z])\.$", re.I)


def read_reply(lines: Iterable[str], speak: Callable[[str, str | None], None]) -> str:
    """Consume only structured server frames. Model text is never parsed as a ticket."""
    parts = []
    waiting = ""
    for line in lines:
        if not line:
            continue
        frame = json.loads(line)
        if not isinstance(frame, dict):
            raise ValueError("Invalid reply frame")
        if frame.get("done") is True:
            ticket = frame.get("confirmation")
            if waiting.strip():
                speak(waiting.strip(), ticket if isinstance(ticket, str) and ticket else None)
            return "".join(parts).strip()
        text = frame.get("text")
        if not isinstance(text, str):
            raise ValueError("Missing reply text")
        parts.append(text)
        waiting += text
        while True:
            boundary = next(
                (m for m in _BOUNDARY.finditer(waiting) if not _ABBREV.search(waiting[:m.start()])),
                None,
            )
            if boundary is None:
                break
            sentence, waiting = waiting[:boundary.end()].strip(), waiting[boundary.end():]
            speak(sentence, None)
    # A connection lost during a tool action must not replay the request.
    raise ValueError("Reply ended without a completion frame")
