# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""The desktop launcher starts OmniRoute only when Astral is configured to use it."""

from __future__ import annotations

import pytest

astral_desktop = pytest.importorskip("astral.astral_desktop")


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        (None, True),
        ("http://127.0.0.1:20128", True),
        ("http://localhost:20128/", True),
        ("http://127.0.0.1:4000", False),
        ("http://router.example:20128", False),
        ("https://api.example.com/201280", False),
    ],
)
def test_uses_local_omniroute(monkeypatch, url, expected):
    if url is None:
        monkeypatch.delenv("OMNIROUTE_URL", raising=False)
    else:
        monkeypatch.setenv("OMNIROUTE_URL", url)
    assert astral_desktop._uses_local_omniroute() is expected
