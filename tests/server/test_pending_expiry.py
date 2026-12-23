# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""A confirmation question that went unanswered must not be approved later."""

from __future__ import annotations

import time

import pytest

pytest.importorskip("fastapi")

from astral.server import assistant_tools, astral_brain  # noqa: E402


@pytest.fixture
def approved(monkeypatch):
    """Run one "yes" turn against a pending action; returns the approval calls."""
    calls = []

    def chat_stream(_convo, *a, **k):
        yield "Yes what?"
        return {"content": "Yes what?"}

    monkeypatch.setattr(astral_brain, "_instant", lambda *a: None)
    monkeypatch.setattr(astral_brain, "_prefetch", lambda *a: None)
    monkeypatch.setattr(astral_brain, "_chat_stream", chat_stream)
    monkeypatch.setattr(
        astral_brain, "_approved", lambda *a: calls.append(a) or "Done."
    )
    monkeypatch.setattr(assistant_tools, "memory_facts", lambda: [])
    astral_brain._DRAFTS.clear()

    def say_yes(age: float):
        astral_brain._DRAFTS["c"] = {"kind": "pc", "ts": time.time() - age}
        list(astral_brain.reply_events("c", [{"role": "user", "content": "yes"}]))
        return calls

    return say_yes


def test_recent_question_can_be_approved(approved):
    assert approved(5)


def test_old_question_is_dropped(approved):
    assert not approved(astral_brain.PENDING_SECONDS + 1)
    assert "c" not in astral_brain._DRAFTS
