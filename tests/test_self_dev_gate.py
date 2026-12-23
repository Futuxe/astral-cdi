# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
from astral.server import astral_brain


def test_self_coding_is_off_unless_opted_in(monkeypatch):
    monkeypatch.delenv("ASTRAL_SELF_DEV", raising=False)
    said = astral_brain._run_tool_raw(
        "t", "self_dev", {"action": "start", "request": "x"}
    )
    assert "switched off" in said
