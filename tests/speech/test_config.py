# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Tests for speech configuration."""

from astral.core.config import SpeechConfig, AstralConfig


def test_speech_config_defaults():
    cfg = SpeechConfig()
    assert cfg.backend == "auto"
    assert cfg.model == "base"
    assert cfg.language == ""
    assert cfg.device == "auto"
    assert cfg.compute_type == "float16"


def test_astral_config_has_speech():
    cfg = AstralConfig()
    assert hasattr(cfg, "speech")
    assert isinstance(cfg.speech, SpeechConfig)
    assert cfg.speech.backend == "auto"


def test_astral_system_has_speech_backend():
    """AstralSystem has a speech_backend attribute."""
    from astral.system import AstralSystem

    assert "speech_backend" in AstralSystem.__dataclass_fields__
