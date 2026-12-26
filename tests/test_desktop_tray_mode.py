# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""The tray says which brain is answering, not only what Astral is doing.

The tooltip and the menu used to say nothing about where an answer comes from, so a user
whose cloud key had died read the same thing as a user with a working one. #236 asks for
the mode to be explicit, and the tray is where you look when the window is closed.
"""

from __future__ import annotations

import pytest

astral_desktop = pytest.importorskip("astral.astral_desktop")

# What the server's brain_mode() can return, and what each has to read as in the tray.
# "local" says who answers, not that nothing leaves: a vision question still posts its
# frame to a cloud key when one is set.
MODES = {
    "local": "local (this PC answers)",
    "hybrid": "hybrid (cloud, then local)",
    "cloud": "cloud",
    "none": "no brain (see desktop.log)",
}


class _Icon:
    title = ""


def _app(mode: str = "") -> object:
    """A tray app without the microphone, models or window it normally builds."""
    app = astral_desktop.AstralApp.__new__(astral_desktop.AstralApp)
    app.state = "idle"
    app.mode = mode
    app.icon = _Icon()
    return app


@pytest.fixture
def app():
    """Only the parts _retitle touches: no microphone, model, window or tray icon."""
    a = astral_desktop.AstralApp.__new__(astral_desktop.AstralApp)
    a.state = "idle"
    a.mode = ""
    a.icon = Icon()
    return a


class Icon:
    title = ""


def test_every_mode_the_server_reports_has_a_line(app):
    for mode in astral_desktop.AstralApp.MODES:
        assert mode in MODES


def test_the_tooltip_names_the_mode_next_to_what_astral_is_doing(app):
    for mode, words in MODES.items():
        app.mode = mode
        app.state = "idle"
        app._retitle()
        assert app.icon.title == f"{astral_desktop.AstralApp.TIPS['idle']} · {words}"


def test_no_mode_claims_nothing_leaves_the_pc(app):
    """With OmniRoute down and only a vision key set the mode is local, yet a vision
    question still posts its frame to integrate.api.nvidia.com first. So no mode may
    promise more than who answers."""
    for mode, words in astral_desktop.AstralApp.MODES.items():
        assert "nothing leaves" not in words, mode
        assert "never leaves" not in words, mode


def test_with_no_mode_yet_the_tooltip_is_what_it_was(app):
    app._retitle()

    assert app.icon.title == astral_desktop.AstralApp.TIPS["idle"]


def test_the_mode_is_read_from_the_server(app, monkeypatch):
    seen = []

    class Resp:
        def json(self):
            return {"mode": "local", "provider": "Ollama", "local_model": "qwen3.5:2b"}

    def get(url, **kwargs):
        seen.append(url)
        return Resp()

    monkeypatch.setattr(astral_desktop.httpx, "get", get)
    app._read_mode()

    assert seen == [f"{astral_desktop.API}/v1/astral/brain"]
    assert app.mode == "local"
    assert "this PC answers" in app.icon.title


def test_an_unknown_mode_is_ignored(app, monkeypatch):
    class Resp:
        def json(self):
            return {"mode": "quantum"}

    monkeypatch.setattr(astral_desktop.httpx, "get", lambda *a, **k: Resp())
    app._read_mode()

    assert app.mode == ""


def test_a_mode_change_retitles_without_a_state_change(app, monkeypatch):
    class Resp:
        def json(self):
            return {"mode": "cloud"}

    monkeypatch.setattr(astral_desktop.httpx, "get", lambda *a, **k: Resp())
    app.state = "thinking"
    app._retitle()
    app._read_mode()

    assert app.icon.title.endswith("· cloud")
    assert "Astral: thinking" in app.icon.title
