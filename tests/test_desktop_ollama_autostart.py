# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Start Ollama for the local model, when the user asked for it and only then.

#236's "optional Ollama autostart" row. Off by default: Astral starting a service
nobody asked for looks exactly like a fault, and Ollama's own installer already puts
itself in the Run key on most PCs. What this covers is the other PCs — a zip install, or
autostart turned off — and the one thing a switch has to do: start it now.
"""

from __future__ import annotations

import pytest

astral_desktop = pytest.importorskip("astral.astral_desktop")

LOCAL = "http://localhost:11434"


@pytest.fixture
def spawned(monkeypatch):
    calls = []

    def spawn(what, cmd, out, cwd):
        calls.append((what, cmd))
        return object()

    monkeypatch.setattr(astral_desktop, "_spawn", spawn)
    monkeypatch.setattr(astral_desktop, "_ollama_cmd", lambda: "/usr/bin/ollama")
    monkeypatch.setattr(astral_desktop, "_ollama_answers", lambda url: False)
    return calls


def test_off_by_default(spawned, tmp_path):
    assert astral_desktop._DEFAULTS["ollama_autostart"] is False

    assert astral_desktop.ensure_ollama(LOCAL, False, None) is None
    assert spawned == []


def test_an_ollama_already_answering_is_left_alone(spawned, monkeypatch):
    monkeypatch.setattr(astral_desktop, "_ollama_answers", lambda url: True)

    assert astral_desktop.ensure_ollama(LOCAL, True, None) is None
    assert spawned == []


def test_switched_on_it_starts_the_ollama_that_is_installed(spawned):
    assert astral_desktop.ensure_ollama(LOCAL, True, None) is None
    assert spawned == [("Ollama", ["/usr/bin/ollama", "serve"])]


def test_another_machines_ollama_is_not_started_here(spawned):
    assert astral_desktop.ensure_ollama("http://192.168.1.20:11434", True, None) is None
    assert spawned == []


def test_a_missing_ollama_says_where_to_get_one(spawned, monkeypatch):
    monkeypatch.setattr(astral_desktop, "_ollama_cmd", lambda: None)

    problem = astral_desktop.ensure_ollama(LOCAL, True, None)

    assert "ollama.com/download" in problem
    assert spawned == []


def test_one_that_will_not_start_is_a_problem_not_a_crash(spawned, monkeypatch):
    monkeypatch.setattr(astral_desktop, "_spawn", lambda *a: None)

    problem = astral_desktop.ensure_ollama(LOCAL, True, None)

    assert "didn't start" in problem


@pytest.mark.parametrize(
    "url", ["http://localhost:11434", "http://127.0.0.1:11434", "http://[::1]:11434"]
)
def test_this_pc_counts_as_local(url):
    assert astral_desktop._is_local_ollama(url)


def test_a_lan_address_does_not(monkeypatch):
    assert not astral_desktop._is_local_ollama("http://192.168.1.20:11434")


def test_the_install_folder_is_found_without_path(tmp_path, monkeypatch):
    exe = tmp_path / "Programs" / "Ollama" / "ollama.exe"
    exe.parent.mkdir(parents=True)
    exe.write_text("", encoding="utf-8")
    monkeypatch.setattr(astral_desktop.shutil, "which", lambda name: None)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))

    assert astral_desktop._ollama_cmd() == str(exe)


def test_switching_it_on_starts_it_now(spawned, monkeypatch, tmp_path):
    monkeypatch.setattr(astral_desktop, "HOME_DIR", tmp_path)
    saved = {}
    monkeypatch.setattr(
        astral_desktop, "save_settings", lambda s: saved.update(s), raising=True
    )
    app = astral_desktop.AstralApp.__new__(astral_desktop.AstralApp)
    app.s = {"listening": True}
    said = []
    app.notify = lambda text: said.append(text)

    app._toggle_ollama()

    assert app.s["ollama_autostart"] is True
    assert saved["ollama_autostart"] is True
    assert spawned == [("Ollama", ["/usr/bin/ollama", "serve"])]
    assert said and "Starting Ollama" in said[0]


def test_switching_it_off_starts_nothing(spawned, monkeypatch, tmp_path):
    monkeypatch.setattr(astral_desktop, "HOME_DIR", tmp_path)
    monkeypatch.setattr(astral_desktop, "save_settings", lambda s: None)
    app = astral_desktop.AstralApp.__new__(astral_desktop.AstralApp)
    app.s = {"ollama_autostart": True}
    app.notify = lambda text: None

    app._toggle_ollama()

    assert app.s["ollama_autostart"] is False
    assert spawned == []
