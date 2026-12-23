# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
from __future__ import annotations

import pytest

astral_desktop = pytest.importorskip("astral.astral_desktop")


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (None, "en"),
        ("", "en"),
        ("   ", "en"),
        ("pt", "pt"),
        (" PT ", "pt"),
        ("es", "es"),
    ],
)
def test_stt_language(monkeypatch, value, expected):
    if value is None:
        monkeypatch.delenv("ASTRAL_STT_LANGUAGE", raising=False)
    else:
        monkeypatch.setenv("ASTRAL_STT_LANGUAGE", value)
    assert astral_desktop._stt_language() == expected


def test_system_prompt_without_reply_language(monkeypatch):
    monkeypatch.delenv("ASTRAL_REPLY_LANGUAGE", raising=False)
    assert astral_desktop.Brain.system_prompt() == astral_desktop.Brain.SYSTEM


def test_system_prompt_with_reply_language(monkeypatch):
    monkeypatch.setenv("ASTRAL_REPLY_LANGUAGE", "Brazilian Portuguese")
    prompt = astral_desktop.Brain.system_prompt()
    assert prompt.startswith(astral_desktop.Brain.SYSTEM)
    expected_suffix = (
        "Always reply in Brazilian Portuguese, whatever language the request is in."
    )
    assert prompt.endswith(expected_suffix)


@pytest.mark.parametrize(
    ("text", "spoken"),
    [
        ("Hello, sir.", True),
        ("Привет, сэр.", True),  # Russian
        ("नमस्ते सर।", True),  # Hindi, Devanagari
        ("42.", True),
        ("...", False),  # punctuation only: nothing to say
        ("___ ", False),
    ],
)
def test_mouth_speaks_sentences_in_any_script(text, spoken):
    mouth = astral_desktop.Mouth.__new__(astral_desktop.Mouth)  # no voice threads
    mouth.q, mouth.gen = astral_desktop.queue.Queue(), 0
    mouth.say(text)
    assert (not mouth.q.empty()) == spoken
