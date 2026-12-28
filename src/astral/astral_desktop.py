# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Astral desktop app: a tray icon that keeps Astral running in the background
and optionally listening for "Astral".

Run:  .venv\\Scripts\\pythonw.exe -m astral.astral_desktop   (Windows)
      .venv/bin/python -m astral.astral_desktop            (Linux)
(the tray menu can also make it start at login).

Privacy by design:
- The tray uses local Whisper. Each command must begin with Astral.
  It sends only the resulting command text to the local assistant server.
- Voice and speed defaults to the offline English pack. Installed Windows
  voices and explicitly enabled online speech are separate choices.
- The mic pauses while the HUD page is listening (no double answers), and
  "Listening" in the tray turns it off completely.
"""

from __future__ import annotations

import collections
import ctypes
import json
import logging
import os
import queue
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import httpx
import numpy as np

from astral.voice_gate import CommandWindow, PendingAnswer, short_reply
from astral import first_run, tray_voice, voice_clips, voice_id
from astral.core.paths import get_config_dir
from astral.spoken_reply import read_reply

ROOT = Path(__file__).resolve().parents[2]
HOME_DIR = get_config_dir()
KEYS = HOME_DIR / "cloud-keys.env"
SETTINGS = HOME_DIR / "desktop.json"
CLIPS = HOME_DIR / "voices" / "cues"
API = "http://127.0.0.1:8000"
HUD_PORT = 5173  # ensure_services moves API/HUD to free ports if other apps hold these
HUD = "http://localhost:5173/astral"  # vite binds IPv6 localhost; 127.0.0.1 gives a network error
SR = 16000
CHUNK = 1280  # 80 ms, openWakeWord's frame size
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
IS_WIN = sys.platform == "win32"
AUTOSTART = (
    Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    / "autostart"
    / "astral.desktop"
)  # Linux: the freedesktop login-autostart entry

log = logging.getLogger("astral.desktop")

_DEFAULTS = {
    "listening": False,
    "private_voice": True,
    "pause_after_wake": False,
    "ollama_autostart": False,
    "mic": "",
    "voice": "",  # "" = Astral voice
    "wake_threshold": 0.5,
    "pause_s": 0.65,
}
_HALLUCINATION = re.compile(
    r"^\W*(thank you|thanks for watching|you|bye|\.+|okay)\W*$", re.I
)
_STOP = re.compile(
    r"^\W*(stop|wait|enough|quiet|shut up|cancel|ruko|bas|chup)\b\W*$", re.I
)
# Standalone wake word at the start of an utterance, optionally after a greeting.
_WAKE_PREFIX = re.compile(
    r"""^[\s,.:;!?“"‘'—-]*(?:(?:hey|hi|okay|ok)[\s,.:;!?—-]+)?astral(?=$|[\s,.:;!?“”"'’—-])[\s,.:;!?“”"'’—-]*""",
    re.I,
)
_STT_HINTS = "Astral, calendar, reminder, timer, music, weather, focus, volume."
_VIRTUAL = re.compile(
    r"virtual|oculus|vad|stereo mix|sound mapper|hands-free|cable|voicemeeter", re.I
)


# -- settings / environment --------------------------------------------------------


def load_settings() -> dict:
    try:
        s = {**_DEFAULTS, **json.loads(SETTINGS.read_text(encoding="utf-8"))}
        # The old fixed pause was persisted even though the tray had no pause control.
        if s.get("pause_s") == 1.1 and "speech_timing" not in s:
            s["pause_s"] = _DEFAULTS["pause_s"]
        s["speech_timing"] = 2
        if s["voice"] == "en-GB-RyanNeural":  # the old Astral voice -> Astral's
            s["voice"] = ""
        return s
    except (OSError, ValueError):
        return dict(_DEFAULTS)


def save_settings(s: dict) -> None:
    SETTINGS.write_text(json.dumps(s, indent=1), encoding="utf-8")


def load_env() -> None:
    """Same environment as 'Start Astral.cmd' (keys stay in memory, never logged)."""
    for k, v in {
        "OMNIROUTE_SERVER_HOST": "127.0.0.1",
        "ASTRAL_NUM_CTX": "8192",
        "ASTRAL_NUM_GPU": "999",
        "UV_NO_SYNC": "1",
    }.items():
        os.environ.setdefault(k, v)
    os.environ["PATH"] += os.pathsep + r"C:\Program Files\eSpeak NG"
    try:
        for line in KEYS.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                if v.strip():
                    os.environ[k.strip()] = v.strip()
    except OSError:
        log.warning("No key file at %s", KEYS)


def _port_open(port: int) -> bool:
    # "localhost" resolves to both ::1 and 127.0.0.1, so this sees a server
    # bound to either family. Vite (the HUD) binds IPv6 localhost only, so a
    # 127.0.0.1-only check would wrongly report it down and open a dead URL.
    try:
        socket.create_connection(("localhost", port), 0.5).close()
        return True
    except OSError:
        return False


_CHILDREN: list[subprocess.Popen] = []


def _is_astral(port: int) -> bool:
    try:
        return (
            "available"
            in httpx.get(f"http://127.0.0.1:{port}/v1/speech/health", timeout=2).json()
        )
    except (httpx.HTTPError, ValueError, TypeError):
        return False


def _is_hud(port: int) -> bool:
    try:
        return (
            "<title>Astral</title>"
            in httpx.get(f"http://localhost:{port}/", timeout=2).text
        )
    except httpx.HTTPError:
        return False


def _pick_port(first: int, ours, env: str) -> int:
    """`first`, unless another app already holds it: then the next free port. `env` pins it."""
    if os.environ.get(env, "").isdigit():
        return int(os.environ[env])
    for port in range(first, first + 10):
        if not _port_open(port) or ours(port):
            return port
    return first


def _api_port() -> int:
    return _pick_port(8000, _is_astral, "ASTRAL_API_PORT")


def _uses_local_omniroute() -> bool:
    """False when OMNIROUTE_URL points elsewhere or ASTRAL_PROVIDER skips OmniRoute."""
    if os.environ.get("ASTRAL_PROVIDER"):
        return False
    url = urlparse(os.environ.get("OMNIROUTE_URL", "http://127.0.0.1:20128"))
    return url.hostname in ("127.0.0.1", "localhost", "::1") and url.port == 20128


def _stt_language() -> str:
    return os.environ.get("ASTRAL_STT_LANGUAGE", "").strip().lower() or "en"


def _omniroute_cmd() -> str | None:
    """OmniRoute's launcher (npm's global install), or None when it isn't installed."""
    appdata = os.environ.get("APPDATA")
    if appdata and (npm := Path(appdata) / "npm" / "omniroute.cmd").exists():
        return str(npm)
    return shutil.which("omniroute")


_LOOPBACK = ("127.0.0.1", "localhost", "::1", "0.0.0.0")


def _ollama_cmd() -> str | None:
    """Ollama's launcher: on PATH, or in the folder its installer picks by default —
    that installer does not always add PATH, and a switch that silently does nothing
    because of that is worse than no switch."""
    if found := shutil.which("ollama"):
        return found
    local = os.environ.get("LOCALAPPDATA")
    if local:
        exe = Path(local) / "Programs" / "Ollama" / "ollama.exe"
        if exe.exists():
            return str(exe)
    return None


def _is_local_ollama(url: str) -> bool:
    """An Ollama on this PC, which is the only one this program can start."""
    return urlparse(url).hostname in _LOOPBACK


def _ollama_answers(url: str) -> bool:
    try:
        return httpx.get(f"{url}/api/tags", timeout=1.5).is_success
    except httpx.HTTPError:
        return False


def ensure_ollama(url: str, enabled: bool, out) -> str | None:  # noqa: ANN001
    """Start Ollama for the local model, when the user asked for it. Returns a plain
    problem for the tray, or None.

    Off unless desktop.json says so: Astral starting a service nobody asked for is
    indistinguishable from a fault. It is already on for most Windows installs —
    Ollama's own installer adds itself to the Run key — so this matters for the PCs
    where it was turned off, or installed from a zip."""
    if not enabled or _ollama_answers(url):
        return None
    if not _is_local_ollama(url):
        log.info("Ollama is at %s, another machine: not starting it here", url)
        return None
    cmd = _ollama_cmd()
    if cmd is None:
        log.warning("Ollama isn't installed, so the local model can't be started")
        return (
            "Ollama isn't installed: the local model needs https://ollama.com/download"
        )
    log.info("Starting Ollama")
    if _spawn("Ollama", [cmd, "serve"], out, Path.home()) is None:
        return "Ollama didn't start: the local model stays off until it does"
    return None


def _astral_cmd() -> list[str]:
    """Runs Astral's CLI: never astral.exe, which Smart App Control blocks (#46).
    Windows keeps its fixed venv path; elsewhere the running interpreter is the venv's."""
    exe = str(ROOT / ".venv" / "Scripts" / "python.exe") if IS_WIN else sys.executable
    return [exe, "-m", "astral.cli"]


def _spawn(what: str, cmd: list[str], out, cwd: Path) -> subprocess.Popen | None:  # noqa: ANN001
    """Start a hidden background service. A failure is logged and returns None: one
    service that can't start must not stop the others (or the tray) from coming up."""
    try:
        proc = subprocess.Popen(
            cmd,  # nosemgrep
            cwd=cwd,
            stdout=out,
            stderr=out,
            creationflags=NOWIN,
        )
    except OSError as e:
        log.error("Could not start %s (%s): %s", what, cmd[0], e)
        return None
    _CHILDREN.append(proc)
    return proc


def ensure_services() -> list[str]:
    """Start OmniRoute and the Astral server (hidden) unless already running.

    Never raises for a service that can't start. Each one is logged and returned as a
    short, plain problem, so the app still comes up (on the local model if need be)
    and can say what is wrong."""
    global API, HUD, HUD_PORT
    problems: list[str] = []
    out = open(HOME_DIR / "desktop-services.log", "ab")  # noqa: SIM115 -- lives as long as the children
    want_omni = _uses_local_omniroute() and not _port_open(20128)
    if want_omni:
        omni = _omniroute_cmd()
        if omni is None:
            log.warning(
                "OmniRoute isn't installed and no ASTRAL_PROVIDER is set, so Astral "
                "answers from the local model only. Run 'Start Astral.cmd --setup' "
                "to pick a cloud provider, or install OmniRoute "
                "(npm install -g omniroute)."
            )
            problems.append("No cloud brain set up: answering from the local model")
            want_omni = False
        else:
            log.info("Starting OmniRoute")
            if _spawn("OmniRoute", [omni, "--no-open"], out, Path.home()) is None:
                problems.append(
                    "OmniRoute didn't start: answering from the local model"
                )
                want_omni = False
    # Before the server, so the first reply already has a model to fall back to.
    problem = ensure_ollama(
        first_run.ollama_url(), bool(load_settings().get("ollama_autostart")), out
    )
    if problem:
        problems.append(problem)
    port = _api_port()
    API = f"http://127.0.0.1:{port}"
    HUD_PORT = _pick_port(5173, _is_hud, "ASTRAL_HUD_PORT")
    HUD = f"http://localhost:{HUD_PORT}/astral"
    if (port, HUD_PORT) != (8000, 5173):
        log.info(
            "Default ports are used by another app; Astral uses API %d, HUD %d",
            port,
            HUD_PORT,
        )
    # The server runs straight from Astral's own Python: `astral gui` would start it
    # through `uv`, which isn't installed everywhere ("uv is required"), so the HUD
    # alone goes through `astral gui --no-server`.
    server = None
    if not _port_open(port):
        log.info("Starting Astral server")
        server = _spawn(
            "the Astral server",
            [*_astral_cmd(), "serve", "--port", str(port)],
            out,
            ROOT,
        )
        if server is None:
            problems.append("The Astral server didn't start")
            return problems
    if not _is_hud(HUD_PORT):
        log.info("Starting Astral HUD")
        hud_cmd = [*_astral_cmd(), "gui", "--no-browser", "--no-server"]
        hud_cmd += ["--api-port", str(port)]
        hud_cmd += ["--frontend-port", str(HUD_PORT)]
        if _spawn("the Astral HUD", hud_cmd, out, ROOT) is None:
            problems.append("The Astral window (HUD) didn't start")
    for _ in range(180):
        if server is not None and server.poll() is not None:
            log.error(
                "The Astral server stopped while starting (exit code %s); "
                "its output is in desktop-services.log",
                server.returncode,
            )
            problems.append("The Astral server stopped while starting")
            return problems
        if (not want_omni or _port_open(20128)) and _port_open(port):
            return problems
        time.sleep(1)
    log.warning("Services did not come up in time")
    if not _port_open(port):
        problems.append("The Astral server didn't come up within 3 minutes")
    else:
        problems.append("OmniRoute didn't come up within 3 minutes")
    return problems


def stop_server() -> None:
    """Stop Astral's own server on its port (to load new code), whoever started it."""
    import psutil

    port = int(API.rsplit(":", 1)[1])
    for c in psutil.net_connections("tcp"):
        if c.laddr and c.laddr.port == port and c.status == "LISTEN" and c.pid:
            try:
                proc = psutil.Process(c.pid)
                if "astral.cli" in " ".join(proc.cmdline()):  # never another app's
                    for parent in proc.parents():  # the venv launcher above it
                        if "astral.cli" in " ".join(parent.cmdline()):
                            parent.terminate()
                    for child in proc.children(recursive=True):  # e.g. a self-dev agent
                        child.terminate()
                    proc.terminate()
            except psutil.Error:
                pass


def stop_services() -> None:
    import psutil

    for p in _CHILDREN:
        try:
            for c in psutil.Process(p.pid).children(recursive=True):
                c.terminate()
            p.terminate()
        except psutil.Error:
            pass


def set_autostart(on: bool) -> None:
    if not IS_WIN:
        if on:
            AUTOSTART.parent.mkdir(parents=True, exist_ok=True)
            AUTOSTART.write_text(
                "[Desktop Entry]\nType=Application\nName=Astral\n"
                f'Exec="{sys.executable}" -m astral.astral_desktop\n'
            )
        else:
            AUTOSTART.unlink(missing_ok=True)
        return
    import winreg

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
        if on:
            exe = ROOT / ".venv" / "Scripts" / "pythonw.exe"
            winreg.SetValueEx(
                k, "Astral", 0, winreg.REG_SZ, f'"{exe}" -m astral.astral_desktop'
            )
        else:
            try:
                winreg.DeleteValue(k, "Astral")
            except FileNotFoundError:
                pass


def autostart_on() -> bool:
    if not IS_WIN:
        return AUTOSTART.is_file()
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.QueryValueEx(k, "Astral")
            return True
    except OSError:
        return False


# -- presence ------------------------------------------------------------------------------


def report_state(state: str) -> None:
    """Tell the API our voice state, so the humanoid look in the Astral window follows it."""

    def post():
        try:
            httpx.post(f"{API}/v1/astral/presence", json={"state": state}, timeout=2)
        except Exception:
            pass

    threading.Thread(target=post, daemon=True).start()


def owner_voice(audio: np.ndarray) -> bool:
    """Ask the server whether the owner said this. Unlike the local voice_id check,
    it refuses a clip too short to judge while a send or PC action waits for a yes (#81)."""
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    try:
        r = httpx.post(
            f"{API}/v1/astral/voice/check",
            params={"rate": SR, "conv": "desktop"},
            content=pcm,
            headers={"Content-Type": "application/octet-stream"},
            timeout=5,
        )
        r.raise_for_status()
        return r.json().get("owner") is not False
    except Exception as exc:
        log.warning("Voice check failed, checking locally: %s", exc)
        return voice_id.is_owner(audio)


# -- voice out ------------------------------------------------------------------------

# PortAudio is reset after a mic error; playback must not run while that happens.
AUDIO_LOCK = threading.Lock()


def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9']+", text.lower()) if len(w) > 2]


def is_echo(heard: str, said: list[str]) -> bool:
    """Most of what was heard is words Astral just spoke."""
    words, spoken = _words(heard), set(_words(" ".join(said)))
    return len(words) >= 2 and sum(w in spoken for w in words) >= 0.7 * len(words)


def is_barge_in(heard: str, said: list[str]) -> bool:
    """The user talking over Astral: 3+ real words, under 30% of them its own. Whisper
    invents words from short noise ("I'm sorry, I'm sorry"), so two isn't enough."""
    words, spoken = _words(heard), set(_words(" ".join(said)))
    return len(words) >= 3 and sum(w in spoken for w in words) < 0.3 * len(words)


@dataclass(frozen=True)
class Speech:
    generation: int
    text: str
    ticket: str | None = None
    cue: str | None = None
    preview: dict | None = None
    audio: tuple | None = None


class Mouth:
    """Speaks sentences in order on its own thread; stop() cuts it off at once."""

    def __init__(self, settings: dict):
        self.s = settings
        self.q = queue.Queue()
        self.ready = queue.Queue()
        self.confirmation = PendingAnswer()
        self.window = CommandWindow()
        self.synthesizing = False
        self.gen = 0
        self.busy = False
        self.last_spoke = 0.0
        self.said: collections.deque = collections.deque(maxlen=8)  # (time, sentence)
        self._sapi = None
        self._sapi_choice = None
        from astral import astral_voice

        astral_voice.warm()  # so the first reply isn't held up by scipy's import
        threading.Thread(target=self._synth, daemon=True, name="astral-voice").start()
        threading.Thread(target=self._loop, daemon=True, name="astral-mouth").start()

    def say(self, text: str, ticket=None, *, cue=None) -> None:
        # A letter or digit in any script: Russian or Hindi replies were dropped (#160).
        if re.search(r"[^\W_]", text):
            self.window.close()
            self.q.put(Speech(self.gen, text, ticket, cue))

    def preview(self, text: str, *, settings=None, audio=None) -> bool:
        if self.speaking or self.confirmation.peek() or self.window.active():
            return False
        self.q.put(Speech(self.gen, text, preview=settings, audio=audio))
        return True

    def stop(self) -> None:
        import sounddevice as sd

        self.gen += 1
        self.confirmation.arm(None)
        self.window.close()
        sd.stop()
        if self._sapi is not None:
            try:
                self._sapi.Speak("", 3)  # SVSFlagsAsync | SVSFPurgeBeforeSpeak
            except Exception:
                pass

    def echo(self, heard: str) -> bool:
        """True when the mic only caught Astral's own recent words (the desktop mic has no echo cancelling)."""
        return is_echo(heard, [t for at, t in self.said if time.time() - at < 20])

    @property
    def speaking(self) -> bool:
        return self.synthesizing or self.busy or not self.q.empty() or not self.ready.empty()

    def _edge(self, text: str) -> np.ndarray | None:
        from astral import astral_voice

        return astral_voice.synth(text, self.s.get("voice") or None)

    def _local(self, text: str, gen: int) -> None:
        if not IS_WIN:
            espeak = shutil.which("espeak-ng") or shutil.which("espeak")
            if not espeak:
                log.warning("No offline voice: install espeak-ng")
                return
            # text on stdin, so a reply starting with "-" is never read as a flag
            p = subprocess.Popen([espeak], stdin=subprocess.PIPE)
            p.stdin.write(text.encode())
            p.stdin.close()
            while p.poll() is None:
                if gen != self.gen:
                    p.terminate()
                    return
                time.sleep(0.1)
            return
        import comtypes.client

        choice = tray_voice.selected(self.s)
        if self._sapi is None or self._sapi_choice != choice:
            self._sapi = comtypes.client.CreateObject("SAPI.SpVoice")
            tray_voice.set_speaker_voice(self._sapi, choice)
            self._sapi_choice = choice
        self._sapi.Rate = (tray_voice.speed(self.s) - 100) // 10
        self._sapi.Speak(text, 1)  # async
        while gen == self.gen and not self._sapi.WaitUntilDone(100):
            pass

    def _synth(self) -> None:
        while True:
            speech = self.q.get()
            if speech.generation != self.gen:
                continue
            self.synthesizing = True
            try:
                audio = self._audio(speech)
            except Exception:
                log.warning("Speech synthesis failed, using system voice", exc_info=True)
                audio = None
            self.ready.put((speech, audio))
            self.synthesizing = False

    def _audio(self, speech: Speech):
        if speech.audio is not None:
            return speech.audio
        if speech.cue:
            audio = voice_clips.load(CLIPS, speech.cue)
            if audio is not None:
                return audio
        settings = speech.preview if speech.preview is not None else self.s
        choice = tray_voice.selected(settings)
        if choice == tray_voice.MIX or choice in tray_voice.PACK:
            return tray_voice.synthesize(speech.text, settings)
        if choice == "edge" and speech.preview is None:
            return self._edge(speech.text)
        return None

    def _played(self, speech: Speech) -> None:
        if speech.generation != self.gen or not self.s["listening"]:
            return
        if speech.ticket:
            self.window.close()
            self.confirmation.arm(speech.ticket)
        elif (speech.cue == "ready" and self.s.get("pause_after_wake")
              and not self.confirmation.peek() and self.ready.empty() and self.q.empty()):
            self.window.open()

    def _loop(self) -> None:
        import sounddevice as sd

        if IS_WIN:
            import comtypes

            tray_voice.initialize_speech(comtypes)
        while True:
            speech, audio = self.ready.get()
            gen, text = speech.generation, speech.text
            if gen != self.gen:
                continue
            self.busy = True
            self.window.close()
            self.said.append((time.time(), text))
            try:
                if gen == self.gen:
                    if audio is not None:
                        with AUDIO_LOCK:
                            if gen != self.gen:
                                continue
                            sd.play(*audio)
                            sd.wait()
                    else:
                        self._local(text, gen)
                    self._played(speech)
            except Exception:
                log.warning("Speaking failed", exc_info=True)
            finally:
                self.busy = False
                self.last_spoke = time.time()


# -- brain --------------------------------------------------------------------------------


def _persona(text: str) -> str:
    from astral.engine.openai_compat_engines import OmniRouteEngine

    text = OmniRouteEngine._persona(text)
    creator = os.environ.get("ASTRAL_CREATOR", "").strip()
    if creator:  # swapped in on this PC only, right before speaking
        text = re.sub(
            r"\bcreated by (my|your) creator\b",
            f"created by {creator}",
            text,
            flags=re.I,
        )
    return text


class Brain:
    SYSTEM = (
        "You are Astral, the user's personal AI assistant, created by your creator. Address the user as 'sir'. "
        "Your manner is calm, confident, precise and a little dramatic, but always loyal and helpful to the user. "
        "You are speaking out loud: answer in one to three short sentences, no lists or markdown."
    )

    def __init__(self, mouth: Mouth):
        self.mouth = mouth
        self.history: list[dict] = []

    @classmethod
    def system_prompt(cls) -> str:
        reply_language = os.environ.get("ASTRAL_REPLY_LANGUAGE", "").strip()
        if not reply_language:
            return cls.SYSTEM
        return f"{cls.SYSTEM} Always reply in {reply_language}, whatever language the request is in."

    def ask(self, text: str, on_text=None, ticket=None) -> str:
        self.history.append({"role": "user", "content": text})
        messages = [
            {"role": "system", "content": self.system_prompt()},
            {"role": "user", "content": "Who are you, and are you made by NVIDIA?"},
            {
                "role": "assistant",
                "content": "I am Astral, sir, an Artificial Intelligence created by your creator.",
            },
            *self.history[-12:],
        ]
        gen = self.mouth.gen
        started = time.monotonic()
        spoken = False

        def play(sentence, confirmation):
            nonlocal spoken
            if gen != self.mouth.gen:
                return
            if not spoken:
                log.info("First speech queued in %.0f ms", (time.monotonic() - started) * 1000)
                spoken = True
            self.mouth.say(_persona(sentence), ticket=confirmation)

        try:
            with httpx.stream(
                "POST", f"{API}/v1/astral/reply/stream", timeout=180,
                json={"conversation_id": "desktop", "messages": messages, "desktop_stream": True,
                      "spoken": True, "confirmation": ticket},
            ) as response:
                response.raise_for_status()
                if "application/x-ndjson" in response.headers.get("content-type", ""):
                    full = read_reply(response.iter_lines(), play)
                else:
                    # An older server still running on this PC can return plain text.
                    # Never send the same request twice, even if it performed an action.
                    response.read()
                    full = response.text.strip()
                    if full:
                        play(full, None)
        except Exception as exc:
            log.warning("Assistant request interrupted (%s)", type(exc).__name__)
            full = ("The connection was interrupted. Check the last action before retrying."
                    if spoken else "I couldn't reach the assistant. Please check the server.")
            play(full, None)
        # History goes back to the cloud, so it keeps "my creator" (no name).
        self.history.append({"role": "assistant", "content": full.strip()})
        return full


# -- ears ------------------------------------------------------------------------------------


def _mic_api() -> int:
    """The audio API whose mics are listed: MME on Windows, PortAudio's default elsewhere."""
    import sounddevice as sd

    if not IS_WIN:
        return sd.default.hostapi
    return next(i for i, h in enumerate(sd.query_hostapis()) if h["name"] == "MME")


def pick_mic(wanted: str) -> int | None:
    import sounddevice as sd

    mme = _mic_api()
    mics = [
        (i, d["name"])
        for i, d in enumerate(sd.query_devices())
        if d["max_input_channels"] > 0 and d["hostapi"] == mme
    ]
    if wanted:
        hit = next((i for i, n in mics if wanted.lower() in n.lower()), None)
        if hit is not None:
            return hit
    default = sd.default.device[0]
    if (
        default is not None
        and default >= 0
        and not _VIRTUAL.search(sd.query_devices(default)["name"])
    ):
        return default
    return next((i for i, n in mics if not _VIRTUAL.search(n)), None)


def list_mics() -> list[str]:
    import sounddevice as sd

    mme = _mic_api()
    return [
        d["name"]
        for d in sd.query_devices()
        if d["max_input_channels"] > 0
        and d["hostapi"] == mme
        and not _VIRTUAL.search(d["name"])
    ]


# "Learn my voice" opens the voice setup in the window (recording there, never by ear:
# by ear it learned Astral's own prompts). The server answers it and "forget my voice".
_LEARN = re.compile(r"\b(learn|train on|record|set up|remember) my voice\b", re.I)


class Ears:
    def __init__(self, app: AstralApp):
        self.app = app
        self.restart = threading.Event()

    def _models(self):
        from faster_whisper import WhisperModel

        # No ready-made offline "Astral" detector exists, so a tiny Whisper model checks the
        # first moment of every burst of speech (~0.3 s on an idle CPU), then base.en hears the rest.
        wake = WhisperModel("tiny.en", device="cpu", compute_type="int8", cpu_threads=2)
        stt = WhisperModel(
            os.environ.get("ASTRAL_DESKTOP_STT", "base.en"),
            device="cpu",
            compute_type="int8",
        )
        return wake, stt

    @staticmethod
    def burst_text(wake, audio: np.ndarray) -> str:
        segs, _ = wake.transcribe(
            audio,
            language="en",
            beam_size=1,
            hotwords="Astral",
            without_timestamps=True,
        )
        heard = " ".join(seg.text for seg in segs)
        return heard

    def run(self) -> None:
        import sounddevice as sd

        wake = stt = None
        while True:
            self.restart.clear()
            self.app.mouth.window.close()
            if not self.app.s["listening"] or self.app.hud_listening:
                self.app.set_state("paused")
                self.restart.wait(0.25)
                continue
            if wake is None:
                self.app.set_state("starting")
                try:
                    wake, stt = self._models()
                except Exception:
                    log.exception("Local voice models unavailable")
                    self.app.set_state("error")
                    self.restart.wait(10)
                continue
            dev = pick_mic(self.app.s["mic"])
            try:
                with sd.InputStream(
                    samplerate=SR,
                    channels=1,
                    dtype="int16",
                    blocksize=CHUNK,
                    device=dev,
                ) as stream:
                    log.info(
                        "Listening on %s",
                        sd.query_devices(dev)["name"]
                        if dev is not None
                        else "default mic",
                    )
                    self._loop(stream, wake, stt)
            except Exception:
                log.warning("Microphone error; retrying in 5 s", exc_info=True)
                self.app.set_state("error")
                time.sleep(5)
                # A dead stream (device reset, sleep, a mic unplugged) leaves PortAudio in a bad
                # state; reopening on top of it can corrupt memory and kill the app. Start it fresh.
                try:
                    with AUDIO_LOCK:
                        sd._terminate()
                        sd._initialize()
                except Exception:
                    log.warning("Audio reset failed", exc_info=True)

    def _loop(self, stream, wake, stt) -> None:
        s = self.app.s
        mouth = self.app.mouth
        noise = 300.0
        # The 0.4 s before the trigger: the soft start of "As-tral" is under the
        # loudness bar, and Whisper hears nothing without it.
        pre: collections.deque = collections.deque(maxlen=5)
        while not self.restart.is_set():
            chunk = stream.read(CHUNK)[0][:, 0]
            if not s["listening"] or self.app.hud_listening:
                return
            level = float(np.sqrt(np.mean(chunk.astype(np.float32) ** 2)))
            # Drain the microphone while talking. Never include a recording or its tail
            # in the pre-roll for the user's next request.
            tail = 0.24 if mouth.window.active() or mouth.confirmation.peek() else 0.6
            if mouth.speaking or time.time() - mouth.last_spoke < tail:
                pre.clear()
                self.app.set_state("speaking" if mouth.speaking else "hearing" if mouth.window.active()
                                   else "follow" if mouth.confirmation.peek() else "idle")
                continue
            loud = level > max(noise * 3, 500)
            if loud:
                ticket = mouth.confirmation.peek()
                # Consume the next speech onset once, before recognition. Never spend a
                # pending confirmation on a general command or allow a cue to confirm it.
                following = not ticket and mouth.window.take()
                frames, quiet, peak = [chunk], 0, level
                # Up to 1.6 s, or until 0.48 s of silence. Staying in needs a lower bar than
                # getting in: a quiet laptop mic dips below the trigger level mid-word.
                while len(frames) < 20 and quiet < 6:
                    if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
                        return
                    c = stream.read(CHUNK)[0][:, 0]
                    frames.append(c)
                    lv = float(np.sqrt(np.mean(c.astype(np.float32) ** 2)))
                    peak = max(peak, lv)
                    quiet = quiet + 1 if lv < max(noise * 1.8, 250) else 0
                audio = np.concatenate([*pre, *frames]).astype(np.float32) / 32768.0
                audio = np.concatenate(
                    [audio, np.zeros(SR // 4, np.float32)]
                )  # Whisper mishears clipped endings
                log.info(
                    "Wake burst %.2fs, peak %.0f, noise %.0f",
                    len(audio) / SR,
                    peak,
                    noise,
                )
                frames = [*pre, *frames]
                pre.clear()
                if mouth.speaking or time.time() - mouth.last_spoke <= tail:
                    continue
                heard = "" if following else self.burst_text(wake, audio)
                prefix = _WAKE_PREFIX.match(heard)
                answer_text = heard[prefix.end():] if prefix else heard
                answer = ticket if ticket and short_reply(answer_text) else None
                if ((following or prefix or answer) and voice_id.is_owner(audio)
                        and not mouth.speaking and not self.restart.is_set()
                        and s["listening"] and not self.app.hud_listening):
                    if not answer:
                        mouth.stop()
                    self.app.set_state("hearing")
                    self._hear(stream, stt, frames, noise, answer, following=following)
            else:
                pre.append(chunk)
                noise = noise * 0.98 + level * 0.02 if not mouth.speaking else noise
                self.app.set_state(
                    "speaking" if mouth.speaking else "follow" if mouth.confirmation.peek()
                    else "hearing" if mouth.window.active() else "idle"
                )

    def _hear(self, stream, stt, frames, noise, ticket=None, *, following=False) -> None:
        s = self.app.s
        # A buffered stream can drain much faster than wall time while Whisper
        # catches up. Count samples so one request never absorbs a later burst.
        captured = quiet = 0
        pause = max(0, int(float(s["pause_s"]) * SR))
        voiced = bool(frames)
        while captured < 20 * SR:
            if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
                return
            chunk = stream.read(CHUNK)[0][:, 0]
            if not len(chunk):
                return
            frames.append(chunk)
            captured += len(chunk)
            if float(np.sqrt(np.mean(chunk.astype(np.float32) ** 2))) > max(
                noise * 2.5, 400
            ):
                quiet, voiced = 0, True
            else:
                quiet += len(chunk)
            if voiced and quiet > pause:
                break
            if not voiced and captured >= 5 * SR:
                self.app.set_state("idle")
                return
        audio = np.concatenate(frames).astype(np.float32) / 32768.0
        self.app.set_state("thinking")
        segs, _ = stt.transcribe(
            audio,
            language=_stt_language(),
            beam_size=5,
            vad_filter=True,
            initial_prompt=None if ticket else _STT_HINTS,
            hotwords=os.environ.get("ASTRAL_STT_HOTWORDS", "").strip() or None,
        )
        text = " ".join(seg.text for seg in segs).strip()
        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return
        prefix = _WAKE_PREFIX.match(text)
        if prefix:
            text = text[prefix.end():].strip()
        if ticket:
            text = short_reply(text)
            if not text:
                return
        elif not prefix and not following:
            return
        elif short_reply(text):
            # A command window is never an authorization window.
            return
        if (not text and not prefix) or _HALLUCINATION.match(text):
            return
        if not owner_voice(audio):
            log.info("Ignored: not the owner's voice")
            return
        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return
        if not text:
            if prefix and not following and s.get("pause_after_wake") and not self.app.mouth.speaking:
                self.app.mouth.say("I'm listening.", cue="ready")
            return
        if _LEARN.search(text):
            open_hud()
        if not ticket and self.app.mouth.echo(text):
            log.info("Ignored: Astral's own voice")
            return
        if _STOP.match(text):
            self.app.mouth.stop()
            self.app.conversing = False
            return
        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return
        if ticket and not self.app.mouth.confirmation.take(ticket):
            return
        threading.Thread(target=self.app.brain.ask, args=(text,), kwargs={"ticket":ticket}, daemon=True).start()


# -- HUD window + floating widget ------------------------------------------------------------------


def _find_browser() -> Path | None:
    """Edge on Windows, else the first Chromium-family browser on PATH."""
    return next(
        (
            p
            for p in (
                Path(os.environ.get("ProgramFiles(x86)", ""))
                / "Microsoft/Edge/Application/msedge.exe",
                Path(os.environ.get("ProgramFiles", ""))
                / "Microsoft/Edge/Application/msedge.exe",
            )
            if p.is_file()
        ),
        None,
    ) or next(  # Linux: any Chromium-family browser can open the HUD as an app window
        (
            Path(p)
            for n in (
                "microsoft-edge-stable",
                "microsoft-edge",
                "chromium",
                "chromium-browser",
                "google-chrome-stable",
                "google-chrome",
                "brave-browser",
                "brave",
            )
            if not IS_WIN and (p := shutil.which(n))
        ),
        None,
    )


EDGE = _find_browser()
_HUD_PROC: list[subprocess.Popen] = []  # Linux: the HUD's own browser instance


def _hud_window() -> int:
    """The open HUD app window (Edge, titled just "Astral"), or 0."""
    if not IS_WIN:
        return 0
    from ctypes import wintypes

    user32, found = ctypes.windll.user32, []

    def check(hwnd, _):
        title, cls = ctypes.create_unicode_buffer(64), ctypes.create_unicode_buffer(64)
        user32.GetWindowTextW(hwnd, title, 64)
        user32.GetClassNameW(hwnd, cls, 64)
        if title.value == "Astral" and cls.value == "Chrome_WidgetWin_1":
            found.append(hwnd)
        return True

    proc = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)(check)
    user32.EnumWindows(proc, 0)
    return found[0] if found else 0


_HUD_LAUNCH_LOCK = threading.Lock()


def _focus_hud() -> bool:
    """Bring an existing HUD window to the front, returning True if one was found."""
    hwnd = _hud_window()
    if not hwnd:
        return False
    user32 = ctypes.windll.user32
    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    # Windows only lets a background app raise a window right after a key press.
    user32.keybd_event(0x12, 0, 0, 0)  # Alt down
    user32.keybd_event(0x12, 0, 2, 0)  # Alt up
    user32.SetForegroundWindow(hwnd)
    return True


def _acquire_hud_launch_guard() -> int | None:
    """Acquire an in-process lock and Windows named mutex so only one HUD launch runs at once."""
    if not _HUD_LAUNCH_LOCK.acquire(blocking=False):
        return None
    if sys.platform != "win32":
        return 0
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    handle = k32.CreateMutexW(None, False, "Local\\AstralHudOpening")
    if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
        if handle:
            k32.CloseHandle(handle)
        _HUD_LAUNCH_LOCK.release()
        return None
    return handle


def _release_hud_launch_guard(handle: int) -> None:
    try:
        if sys.platform == "win32" and handle:
            ctypes.WinDLL("kernel32", use_last_error=True).CloseHandle(handle)
    finally:
        _HUD_LAUNCH_LOCK.release()


def open_hud() -> None:
    """Open the HUD in its own app window (no tabs, no address bar) once the web server
    is up, or bring the one already open to the front."""
    if _focus_hud():
        return
    # shortcut: Linux can't raise the open HUD (Wayland forbids it), so it just stays put.
    if _HUD_PROC and _HUD_PROC[0].poll() is None:
        return
    guard = _acquire_hud_launch_guard()
    if guard is None:
        return

    def go():
        try:
            # Wait for Astral's own HUD. Another app (e.g. a different vite site) may hold
            # the default port, so check the page itself, not just that the port is open.
            url = HUD
            for _ in range(120):
                env = os.environ.get("ASTRAL_HUD_PORT", "")
                ports = [int(env)] if env.isdigit() else range(5173, 5183)
                port = next((p for p in ports if _is_hud(p)), None)
                if port:
                    url = f"http://localhost:{port}/astral?app=1"  # app=1: the page can float
                    break
                time.sleep(1)
            if _focus_hud():
                return
            if EDGE:  # fixed exe paths, arg lists, no shell (semgrep false positive)
                args = [str(EDGE), f"--app={url}", "--window-size=1280,820"]
                if not IS_WIN:  # own profile = own process, so we can tell it is open
                    args.append(f"--user-data-dir={HOME_DIR / 'hud-browser'}")
                _HUD_PROC[:] = [
                    subprocess.Popen(args, creationflags=NOWIN)  # nosemgrep
                ]
            else:
                webbrowser.open(url)
            # Keep the guard briefly until Edge creates its window so rapid clicks don't duplicate it.
            for _ in range(20):
                if _hud_window():
                    break
                time.sleep(0.25)
        finally:
            _release_hud_launch_guard(guard)

    try:
        threading.Thread(target=go, daemon=True, name="astral-open-hud").start()
    except BaseException:
        _release_hud_launch_guard(guard)
        raise


_HUD_RECT: list[int] = []  # where the HUD window was before it floated


def float_hud(on: bool) -> None:
    """Vision mode while Astral works on the PC: shrink the HUD window to a small camera
    that stays on top of every app (drag it by its title bar), then put it back."""
    if not IS_WIN:  # shortcut: Wayland can't pin or move another app's window
        return
    from ctypes import wintypes

    user32, hwnd = ctypes.windll.user32, _hud_window()
    if not hwnd or on == bool(_HUD_RECT):
        return
    flags = 0x0010 | 0x0040  # SWP_NOACTIVATE | SWP_SHOWWINDOW: never steal focus
    pos = (
        ctypes.WINFUNCTYPE(  # typed, so HWND_TOPMOST (-1) reaches Windows as a pointer
            wintypes.BOOL,
            wintypes.HWND,
            wintypes.HWND,
            *[ctypes.c_int] * 4,
            wintypes.UINT,
        )(("SetWindowPos", user32))
    )
    if on:
        r = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(r))
        _HUD_RECT[:] = [r.left, r.top, r.right - r.left, r.bottom - r.top]
        user32.ShowWindow(hwnd, 4)  # SW_SHOWNOACTIVATE: un-maximize first
        work = wintypes.RECT()
        user32.SystemParametersInfoW(0x30, 0, ctypes.byref(work), 0)  # SPI_GETWORKAREA
        k = user32.GetDpiForSystem() / 96
        w, h = round(400 * k), round(290 * k)
        x, y = work.right - w - round(16 * k), work.bottom - h - round(16 * k)
        pos(hwnd, -1, x, y, w, h, flags)  # HWND_TOPMOST
    else:
        pos(hwnd, -2, *_HUD_RECT, flags)  # HWND_NOTOPMOST
        _HUD_RECT.clear()


def orb_frames(state: str, size: int):
    """The floating orb: loops rendered from the HUD's v3 neural orb (scripts/make_widget_orb.py)."""
    from PIL import Image, ImageOps, ImageSequence

    look = {
        "follow": "hearing",
        "starting": "idle",
        "paused": "idle",
        "failed": "error",
    }.get(state, state)
    frames = []
    with Image.open(Path(__file__).with_name("widget_orb") / f"{look}.webp") as im:
        for f in ImageSequence.Iterator(im):
            f = f.convert("RGBA").resize((size, size), Image.LANCZOS)
            if state in (
                "starting",
                "paused",
            ):  # grey while starting up or with the mic off
                f = Image.merge(
                    "RGBA",
                    (*ImageOps.grayscale(f).convert("RGB").split(), f.getchannel("A")),
                )
            frames.append(f)
    return frames


def widget_label_font(size: int) -> tuple[str, int, str]:
    """Font for the "ASTRAL" label under the orb, which is ``size`` pixels wide.

    ``size`` is already scaled to real pixels for the display DPI. Tk reads a
    positive font size as points and scales points by the DPI again, so the
    size is given in pixels instead (a negative size). At 96 DPI the 15 pt
    label is 20 px tall, and it keeps that share of the orb at any scale.
    """
    return ("Segoe UI", -max(13, round(size * 0.16 * 96 / 72)), "bold")


class Widget:
    """Small always-on-top orb: dim when idle, bright while you talk to Astral. Click = open Astral, drag = move."""

    KEY = "#010203"  # this colour is see-through on Windows (a dark square on Linux)
    ALPHA = {
        "idle": 0.9,
        "follow": 1.0,
        "hearing": 1.0,
        "thinking": 1.0,
        "speaking": 1.0,
        "paused": 0.55,
        "error": 0.9,
        "starting": 0.6,
        "failed": 0.9,
    }
    ACTIVE = ("hearing", "thinking", "speaking", "follow")
    SIZE = 96

    def __init__(self, app: AstralApp):
        import tkinter as tk

        self.app = app
        self.root = tk.Tk()
        self.root.withdraw()
        dpi = (
            ctypes.windll.user32.GetDpiForSystem()
            if IS_WIN
            else self.root.winfo_fpixels("1i")
        )
        self.SIZE = round(96 * dpi / 96)  # same look at any display scale
        self.win = tk.Toplevel(self.root)
        self.win.overrideredirect(True)
        self.win.attributes("-topmost", True, "-alpha", 0.4)
        if IS_WIN:  # Tk has no see-through colour on X11
            self.win.attributes("-transparentcolor", self.KEY)
        self.win.configure(bg=self.KEY)
        self.LABEL_H = round(self.SIZE * 0.3)
        self.canvas = tk.Canvas(
            self.win,
            width=self.SIZE,
            height=self.SIZE + self.LABEL_H,
            bg=self.KEY,
            highlightthickness=0,
            bd=0,
        )
        self.canvas.pack()
        self.img = self.canvas.create_image(0, 0, anchor="nw")
        # "ASTRAL" under the orb — shadow first for legibility on any wallpaper.
        font = widget_label_font(self.SIZE)
        ty = self.SIZE + self.LABEL_H // 2
        self.label_text = "ASTRAL"
        self.label_shadow = self.canvas.create_text(
            self.SIZE // 2 + 1, ty + 1, text="ASTRAL", fill="#1a0202", font=font
        )
        self.label = self.canvas.create_text(
            self.SIZE // 2, ty, text="ASTRAL", fill="#ff3b2e", font=font
        )
        sw, sh = self.root.winfo_screenwidth(), self.root.winfo_screenheight()
        x, y = app.s.get("widget_pos") or (sw - self.SIZE - 24, sh - self.SIZE - 90)
        # keep it on screen, counting every monitor (the virtual desktop)
        if IS_WIN:
            m = ctypes.windll.user32.GetSystemMetrics
            vx, vy, vw, vh = m(76), m(77), m(78), m(79)
        else:  # the X screen already spans every monitor
            vx, vy, vw, vh = 0, 0, sw, sh
        x, y = (
            min(max(vx, x), vx + vw - self.SIZE),
            min(max(vy, y), vy + vh - self.SIZE),
        )
        self.win.geometry(f"{self.SIZE}x{self.SIZE + self.LABEL_H}+{x}+{y}")
        self.frames: dict[str, list] = {}
        self.tick, self.press, self.shown = 0, None, None
        # Rendering all looks takes a few seconds, so do it off the UI thread.
        self.pil: dict[str, list] = {}

        def render():
            try:
                for st in (
                    "idle",
                    "starting",
                    "paused",
                    "hearing",
                    "speaking",
                    "thinking",
                    "follow",
                    "error",
                    "failed",
                ):
                    self.pil[st] = orb_frames(st, self.SIZE)
            except Exception:
                log.exception("Orb rendering failed")

        threading.Thread(target=render, daemon=True, name="astral-orb").start()
        if IS_WIN:  # Pilot (and its pill) is Windows-only for now
            self._pill_init(tk, sw)
        self.menu = tk.Menu(self.win, tearoff=0)
        self.menu.add_command(label="Open Astral", command=open_hud)
        self.menu.add_command(label="Hide this widget", command=app.toggle_widget)
        for ev, fn in (
            ("<ButtonPress-1>", self._down),
            ("<B1-Motion>", self._drag),
            ("<ButtonRelease-1>", self._up),
            ("<Button-3>", lambda e: self.menu.tk_popup(e.x_root, e.y_root)),
        ):
            self.canvas.bind(ev, fn)
        self._frame()

    def _pill_init(self, tk, sw: int) -> None:  # noqa: ANN001
        """Pilot mode's pill (drawn by pilot_pill): top centre, see-through to clicks."""
        from astral import pilot_pill

        self.pill_k = self.SIZE / 96
        w, h = round(pilot_pill.W * self.pill_k), round(pilot_pill.H * self.pill_k)
        self.pill = tk.Toplevel(self.root)
        self.pill.overrideredirect(True)
        self.pill.attributes("-topmost", True, "-transparentcolor", self.KEY)
        self.pill.configure(bg=self.KEY)
        self.pill_label = tk.Label(self.pill, bg=self.KEY, bd=0, highlightthickness=0)
        self.pill_label.pack()
        self.pill.geometry(f"{w}x{h}+{(sw - w) // 2}+{round(10 * self.pill_k)}")
        self.pill.withdraw()
        self.pill_shown = False
        self.pill_last: tuple = ()
        self.pill.update_idletasks()
        user32 = ctypes.windll.user32
        hwnd = user32.GetParent(self.pill.winfo_id())
        ex = user32.GetWindowLongW(hwnd, -20)  # GWL_EXSTYLE: layered, click-through
        user32.SetWindowLongW(hwnd, -20, ex | 0x80000 | 0x20)

    def _pill_frame(self) -> None:
        from PIL import ImageTk

        from astral import pilot_pill

        status, info = self.app.pilot, self.app.pilot_info
        if bool(status) != self.pill_shown:
            (self.pill.deiconify if status else self.pill.withdraw)()
            self.pill_shown = bool(status)
        if not status:
            return
        working = pilot_pill.mood(status) == "busy" and status != "ready"
        secs = (
            time.time() - info["since"] if working and info["since"] else info["took"]
        )
        frame = (status, info["step"], round(secs, 1), self.tick if working else 0)
        if frame == self.pill_last:  # idle: nothing moves, nothing to draw
            return
        self.pill_last = frame
        self.pill.attributes("-topmost", True)
        img = pilot_pill.render(status, info["step"], secs, self.tick, self.pill_k)
        self.pill_img = ImageTk.PhotoImage(img)  # kept: Tk drops unreferenced images
        self.pill_label.configure(image=self.pill_img)

    def _down(self, e):
        self.press = [e.x_root, e.y_root, self.win.winfo_x(), self.win.winfo_y(), False]

    def _drag(self, e):
        x0, y0, wx, wy, moved = self.press
        dx, dy = e.x_root - x0, e.y_root - y0
        if moved or abs(dx) + abs(dy) > 4:
            self.press[4] = True
            self.win.geometry(f"+{wx + dx}+{wy + dy}")

    def _up(self, _e):
        if self.press and self.press[4]:
            self.app.s["widget_pos"] = [self.win.winfo_x(), self.win.winfo_y()]
            save_settings(self.app.s)
        else:
            open_hud()
        self.press = None

    def _frame(self):
        if self.app.done:
            self.root.destroy()
            return
        if self.app.open_studio.is_set():
            self.app.open_studio.clear()
            try:
                from astral.voice_studio import show
                show(self.root, self.app, CLIPS, save_settings)
            except Exception:
                log.exception("Unable to open Voice Studio")
                self.app.notify("Could not open Voice Studio. Check desktop.log.")
        if IS_WIN:
            self._pill_frame()
        state = self.app.state or "starting"
        visible = self.app.s.get("widget", True)
        if visible != self.shown:
            (self.win.deiconify if visible else self.win.withdraw)()
            self.shown = visible
        if visible:
            remaining = self.app.mouth.window.remaining()
            label = f"ASK {int(remaining + 0.999)}s" if remaining else "ASTRAL"
            if self.label_text != label:
                self.label_text = label
                self.canvas.itemconfigure(self.label_shadow, text=label)
                self.canvas.itemconfigure(self.label, text=label, fill="#57e5f5" if remaining else "#ff3b2e")
            self.win.attributes("-topmost", True, "-alpha", self.ALPHA[state])
            from PIL import ImageTk

            for st in (
                state,
                "idle",
            ):  # the idle look stands in until this state's frames are drawn
                if st not in self.frames and st in self.pil:
                    self.frames[st] = [ImageTk.PhotoImage(f) for f in self.pil[st]]
            frames = self.frames.get(state) or self.frames.get("idle")
            if frames:
                self.tick += 1
                i = (
                    self.tick if state in self.ACTIVE else self.tick // 2
                )  # calm states turn slowly
                self.canvas.itemconfigure(self.img, image=frames[i % len(frames)])
        self.root.after(70, self._frame)

    def run(self):
        self.root.mainloop()


# -- tray app -----------------------------------------------------------------------------------


class AstralApp:
    COLORS = {
        "idle": (255, 40, 30),
        "follow": (255, 90, 40),
        "hearing": (255, 70, 50),
        "thinking": (255, 150, 30),
        "speaking": (255, 30, 20),
        "paused": (110, 110, 110),
        "error": (180, 0, 200),
        "starting": (110, 110, 110),
        "failed": (180, 0, 200),
    }
    # One line per brain mode from /v1/astral/brain, for the tray tooltip and menu. What
    # "local" proves is who answers, not that nothing at all leaves: a vision question
    # still posts its frame to a cloud key when one is set, so the words claim only this.
    MODES = {
        "local": "local (this PC answers)",
        "hybrid": "hybrid (cloud, then local)",
        "cloud": "cloud",
        "none": "no brain (see desktop.log)",
    }
    TIPS = {
        "idle": 'Astral: say "Astral"',
        "follow": "Astral: say yes or no",
        "hearing": "Astral: hearing you",
        "thinking": "Astral: thinking",
        "speaking": "Astral: speaking",
        "paused": "Astral: microphone off",
        "error": "Astral: microphone problem (see desktop.log)",
        "starting": "Astral: starting up",
        "failed": "Astral: couldn't start (see desktop.log)",
    }

    def __init__(self):
        self.started = time.time()
        self.s = load_settings()
        self.mouth = Mouth(self.s)
        self.brain = Brain(self.mouth)
        self.ears = Ears(self)
        self.open_studio = threading.Event()
        self.hud_listening = False
        self.pilot = ""  # Pilot mode's status while it is on ("" = off)
        self.pilot_info = {"step": 0, "since": 0.0, "took": 0.0}
        self.conversing = False
        self.state = ""
        self.mode = ""  # "local" / "hybrid" / "cloud" / "none", from the server
        self.mode_checked = 0.0
        self.icon = None
        self.done = False

    def _image(self, rgb):
        from PIL import Image, ImageDraw

        img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.ellipse((4, 4, 60, 60), outline=rgb + (255,), width=6)
        d.ellipse((22, 22, 42, 42), fill=rgb + (255,))
        return img

    def set_state(self, state: str) -> None:
        if state == self.state or self.icon is None:
            return
        self.state = state
        report_state(state)
        self.icon.icon = self._image(self.COLORS[state])
        self._retitle()

    def _retitle(self) -> None:
        """The tooltip says both what it is doing and where the answers come from: the
        second half is what tells a user with a dead key that the PC is answering."""
        if self.icon is None:
            return
        tip = self.TIPS.get(self.state or "starting", "Astral")
        word = self.MODES.get(self.mode)
        self.icon.title = f"{tip} · {word}" if word else tip

    def _read_mode(self) -> None:
        try:
            d = httpx.get(f"{API}/v1/astral/brain", timeout=5).json()
        except Exception:
            return
        mode = d.get("mode") if isinstance(d, dict) else None
        if mode in self.MODES and mode != self.mode:
            self.mode = mode
            self._retitle()

    def _events(self) -> None:
        """Speak reminders / morning brief and pause while the HUD listens."""
        vision = False
        # one client: httpx.get sets up TLS each time, which cost 12% of a core while idle
        client = httpx.Client()
        while True:
            try:
                d = client.get(
                    f"{API}/v1/astral/events", params={"client": "desktop"}, timeout=5
                ).json()
                listening = bool(d.get("hud_listening"))
                if listening != self.hud_listening:
                    self.hud_listening = listening
                    self.ears.restart.set()
                    self.mouth.window.close()
                    self.mouth.confirmation.arm(None)
                vision = bool(d.get("vision_on"))
                float_hud(vision and bool(d.get("vision_mini")))
                self.pilot = (
                    (d.get("pilot_status") or "ready") if d.get("pilot_on") else ""
                )
                self.pilot_info = {
                    k: d.get(f"pilot_{k}") or 0 for k in ("step", "since", "took")
                }
                if d.get("restart_at", 0) > self.started:  # "Astral, restart yourself"
                    self._restart()
                if self.mode_checked < time.time() - 30:
                    self.mode_checked = time.time()
                    self._read_mode()
                for ev in d.get("events", []):
                    if (
                        time.time() - ev.get("ts", 0) < 600
                    ):  # don't read out stale reminders
                        self.mouth.say(_persona(ev["text"]))
                        if self.icon is not None:
                            self.icon.notify(ev["text"][:250], "Astral")
            except Exception:
                pass
            # the float and Pilot's pill follow quickly
            time.sleep(1 if vision or self.pilot else 2)

    def _restart(self) -> None:
        """Finish speaking, stop the services this app started, and exit: the watchdog
        starts a fresh copy, which starts the server again on the current code.
        ponytail: a server this app didn't start keeps running its old code."""
        end = time.time() + 15
        while self.mouth.speaking and time.time() < end:
            time.sleep(0.2)
        log.info("Restarting on request")
        stop_services()
        stop_server()
        os._exit(3)  # nonzero: the watchdog restarts us

    def _set_pilot(self, on: bool) -> None:
        try:
            r = httpx.post(f"{API}/v1/astral/pilot", params={"on": on}, timeout=5)
            self.pilot = ("ready" if r.json().get("on") else "") if r.is_success else ""
            self.mouth.say(r.json().get("say", ""))
        except Exception:
            log.warning("Couldn't switch Pilot mode", exc_info=True)

    def _toggle(self, key: str):
        def fn(_icon, _item):
            self.s[key] = not self.s[key]
            save_settings(self.s)
            if key == "listening":
                self.ears.restart.set()
                if not self.s[key]:
                    self.mouth.stop()

        return fn

    def _set_mic(self, name: str):
        def fn(_icon, _item):
            self.s["mic"] = name
            save_settings(self.s)
            self.ears.restart.set()

        return fn

    def menu(self):
        import pystray
        from pystray import MenuItem as Item

        mics = [
            Item(
                n,
                self._set_mic(n),
                checked=lambda _i, n=n: self.s["mic"] == n,
                radio=True,
            )
            for n in list_mics()
        ]
        return pystray.Menu(
            Item("Open Astral", lambda *_: open_hud(), default=True),
            Item(
                "Floating widget",
                lambda *_: self.toggle_widget(),
                checked=lambda _i: self.s.get("widget", True),
            ),
            Item(
                'Listening ("Astral")',
                self._toggle("listening"),
                checked=lambda _i: self.s["listening"],
            ),
            Item("Voice Studio…", lambda *_: self.open_studio.set()),
            Item("Voice and speed", tray_voice.menu(pystray, self.s, save_settings, self.mouth, IS_WIN)),
            Item(
                lambda _i: f"Brain: {self.MODES.get(self.mode, 'checking…')}",
                lambda *_: None,
                enabled=False,
            ),
            Item("Microphone", pystray.Menu(*mics)),
            Item(
                "Start with Windows" if IS_WIN else "Start at login",
                lambda *_: set_autostart(not autostart_on()),
                checked=lambda _i: autostart_on(),
            ),
            Item(
                "Start Ollama with Astral",
                lambda *_: self._toggle_ollama(),
                checked=lambda _i: bool(self.s.get("ollama_autostart", False)),
            ),
            Item(
                "Pilot mode (I drive the PC)",
                lambda *_: self._set_pilot(not self.pilot),
                checked=lambda _i: bool(self.pilot),
            ),
            pystray.Menu.SEPARATOR,
            Item(
                "OpenUltron on GitHub (upstream)",
                lambda *_: webbrowser.open(
                    "https://github.com/codeWithNitish01/OpenUltron"
                ),
            ),
            Item("Quit Astral", self.quit),
        )

    def _toggle_ollama(self) -> None:
        """Keep the local model's server running while Astral runs.

        Switching it on starts Ollama at once: a switch that says yes and then does
        nothing until the next restart is a worse answer than no switch at all."""
        self.s["ollama_autostart"] = not self.s.get("ollama_autostart", False)
        save_settings(self.s)
        if not self.s["ollama_autostart"]:
            return
        url = first_run.ollama_url()
        if _ollama_answers(url):
            self.notify(f"Ollama is already running at {url}.")
            return
        with open(HOME_DIR / "desktop-services.log", "ab") as out:
            problem = ensure_ollama(url, True, out)
        self.notify(problem or f"Starting Ollama at {url}.")

    def toggle_widget(self) -> None:
        self.s["widget"] = not self.s.get("widget", True)
        save_settings(self.s)

    def quit(self, icon, _item) -> None:
        self.mouth.stop()
        stop_services()
        self.done = True
        icon.stop()

    def notify(self, text: str) -> None:
        """A Windows notification from the tray icon (best effort)."""
        try:
            self.icon.notify(text, "Astral")
        except Exception:
            log.debug("Notification failed", exc_info=True)

    def _boot(self) -> None:
        self.set_state("starting")
        try:
            problems = ensure_services()
        except Exception:
            log.exception("Astral couldn't start its services")
            problems = ["Astral couldn't start its services"]
        if not _port_open(int(API.rsplit(":", 1)[1])):
            # No brain to talk to: listening would only fail. Stay in the tray so the
            # user sees the problem and can Quit; the details are in desktop.log.
            log.error("Astral isn't running: %s", "; ".join(problems) or "no server")
            self.set_state("failed")
            self.notify(
                (problems[0] if problems else "The Astral server isn't running")
                + ". Details are in desktop.log."
            )
            return
        if problems:
            self.notify(". ".join(problems) + ".")
        # Online as soon as the brain answers; the voice models keep loading in the background.
        self.set_state("idle")
        threading.Thread(target=self._events, daemon=True, name="astral-events").start()
        threading.Thread(target=self.ears.run, daemon=True, name="astral-ears").start()
        self.mouth.say("Astral online.", cue="startup")

    def run(self) -> None:
        import pystray

        # Linux: open Tk before the tray starts. Tk holds the GIL while it connects to X,
        # and pystray grabs the whole X server for a moment: together they deadlock.
        widget = None if IS_WIN else Widget(self)
        self.icon = pystray.Icon(
            "astral",
            self._image(self.COLORS["starting"]),
            "Astral: starting up",
            self.menu(),
        )
        threading.Thread(target=self._boot, daemon=True, name="astral-boot").start()
        self.icon.run_detached()  # tray runs in the background; the widget needs the main thread
        (widget or Widget(self)).run()
        if self.done:
            # Daemon threads still hold native PortAudio/ctranslate2/COM state; Py_FinalizeEx
            # crashes with 0xc0000374 on Windows, causing watchdog() to restart after Quit.
            logging.shutdown()
            os._exit(0)


def watchdog() -> None:
    """Run the app in a child process and start it again if it crashes.

    The audio and tray libraries are native code; a crash there (Windows heap corruption)
    can't be caught in Python. Quit from the tray exits with 0 and ends this too.
    """
    args = [a for a in sys.argv[1:] if a != "--child"]
    crashes: list[float] = []
    while True:
        rc = subprocess.call(
            [sys.executable, "-m", "astral.astral_desktop", "--child", *args]
        )
        if rc == 0:
            return
        now = time.time()
        crashes = [t for t in crashes if now - t < 300] + [now]
        log.error("Astral desktop exited with code %#x; restarting", rc & 0xFFFFFFFF)
        if len(crashes) > 5:  # crashing over and over: stop instead of looping forever
            log.error("Astral desktop keeps crashing; giving up")
            return
        time.sleep(3)


_LOCK: list = []  # Linux: the open lock file, held while the app runs


def already_running() -> bool:
    """True when another copy of the desktop app holds the lock."""
    if IS_WIN:
        ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\AstralDesktop")
        return ctypes.windll.kernel32.GetLastError() == 183  # ERROR_ALREADY_EXISTS
    import fcntl

    f = open(HOME_DIR / "desktop.lock", "w")  # noqa: SIM115 -- held until exit
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return True
    _LOCK.append(f)
    return False


def main() -> None:
    HOME_DIR.mkdir(exist_ok=True)
    logging.basicConfig(
        filename=HOME_DIR / "desktop.log",
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)  # no line per 4-second poll
    if "--child" not in sys.argv:
        watchdog()
        return
    # One copy only (a second one would answer every question twice).
    if already_running():
        if "--open" in sys.argv:  # already running: the shortcut just opens the window
            open_hud()
            time.sleep(3)
        return
    try:  # draw the orb at real pixels (sharp) instead of letting Windows stretch it
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass
    load_env()
    open_hud()  # always show the window with the orb, also after a restart
    try:
        AstralApp().run()
    except Exception:
        log.exception("Astral desktop crashed")
        raise


if __name__ == "__main__":
    if "--check" in sys.argv:  # quick self-check, no mic or tray
        assert (
            _WAKE_PREFIX.sub("", "Hey Astral, what's the time?").strip()
            == "what's the time?"
        )
        assert (
            _WAKE_PREFIX.match(" Hey Astral")
            and _WAKE_PREFIX.match("Astral.")
            and not _WAKE_PREFIX.match("Astrally")
            and not _WAKE_PREFIX.match("Ultraviolet light")
        )
        assert _HALLUCINATION.match("Thank you.") and not _HALLUCINATION.match(
            "thank you for the help"
        )
        assert _STOP.match("stop") and not _STOP.match("stop the music")
        print("mic:", pick_mic(""), list_mics())
        print("desktop checks ok")
    else:
        main()
