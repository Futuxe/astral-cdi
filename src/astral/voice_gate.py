"""Hands-free responses are limited to the exact prompt just played."""
import re
import time
from threading import Lock


def short_reply(heard: str) -> str:
    matched = re.fullmatch(r"\s*(yes|no|cancel)(?:[, ]+please)?[.!?,\s]*", heard, re.I)
    return ("yes" if matched[1].casefold() == "yes" else "no") if matched else ""


class PendingAnswer:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = Lock()
        self._deadline = 0.0
        self._ticket = None

    def arm(self, ticket):
        with self._lock:
            self._ticket = ticket
            self._deadline = self._clock() + 12 if ticket else 0.0

    def peek(self):
        with self._lock:
            return self._ticket if self._clock() < self._deadline else None

    def take(self, expected):
        with self._lock:
            if not expected or self._ticket != expected or self._clock() >= self._deadline:
                return False
            self._ticket = None
            return True


class CommandWindow:
    """One speech onset after the wake cue, independent of yes/no authorization."""

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = Lock()
        self._deadline = 0.0

    def open(self):
        with self._lock:
            self._deadline = self._clock() + 6

    def close(self):
        with self._lock:
            self._deadline = 0.0

    def remaining(self):
        with self._lock:
            return max(0.0, self._deadline - self._clock())

    def active(self):
        return self.remaining() > 0

    def take(self):
        with self._lock:
            valid = self._clock() < self._deadline
            self._deadline = 0.0
            return valid
