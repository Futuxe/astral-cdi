"""Tray speech choices. Windows voice IDs are matched only against installed SAPI tokens."""
from __future__ import annotations

import logging
import os
from collections.abc import Callable

from astral.local_voice import DEFAULT_VOICE

log = logging.getLogger("astral.desktop")
PACK = {
    "bm_george": "George (UK)",
    "bm_lewis": "Lewis (UK)",
    "bf_emma": "Emma (UK)",
    "bf_isabella": "Isabella (UK)",
    "am_adam": "Adam (US)",
    "am_michael": "Michael (US)",
    "af_heart": "Heart (US)",
    "af_bella": "Bella (US)",
}
SPEEDS = (80, 90, 100, 110, 120)
MIX = "custom-mix"


def blend(settings: dict) -> tuple[str, str, int]:
    first, second = settings.get("mix_first"), settings.get("mix_second")
    amount = settings.get("mix_percent")
    if not (isinstance(first, str) and first in PACK and isinstance(second, str)
            and second in PACK and first != second and type(amount) is int and 0 < amount < 100):
        return "bm_george", "bm_lewis", 35
    return first, second, amount


def synthesize(text: str, settings: dict):
    from astral.local_voice import render

    choice = selected(settings)
    if choice == MIX:
        first, second, amount = blend(settings)
        return render(text, voice=first, second=second, percent=amount, speed=speed(settings) / 100)
    if choice in PACK:
        return render(text, voice=choice, speed=speed(settings) / 100)
    raise ValueError("Expected an offline voice")


def speed(settings: dict) -> int:
    percent = settings.get("speech_speed")
    return percent if type(percent) is int and percent in SPEEDS else 110


def selected(settings: dict) -> str:
    if settings.get("private_voice", True):
        if settings.get("speech_mode") == "mix":
            return MIX
        voice = settings.get("pack_voice")
        return voice if isinstance(voice, str) and voice in PACK else DEFAULT_VOICE
    mode = settings.get("speech_mode")
    if mode in (None, "edge") and os.environ.get("ASTRAL_ONLINE_VOICE") == "1":
        return "edge"
    token = settings.get("sapi_voice")
    return "system:" + (token if isinstance(token, str) else "")


def configure(settings: dict, choice: str) -> None:
    if choice in PACK:
        settings.update(private_voice=True, pack_voice=choice, speech_mode="pack")
    elif choice == MIX:
        settings.update(private_voice=True, speech_mode="mix")
    elif choice.startswith("system:"):
        settings.update(private_voice=False, speech_mode="system", sapi_voice=choice[7:])
    elif choice == "edge" and os.environ.get("ASTRAL_ONLINE_VOICE") == "1":
        settings.update(private_voice=False, speech_mode="edge")
    else:
        raise ValueError("Unknown or disabled voice")


def tokens(speaker):
    catalog = speaker.GetVoices()
    for i in range(catalog.Count):
        yield catalog.Item(i)


def initialize_speech(com) -> bool:
    """Keep the caller's COM apartment and report whether we own an initialization."""
    try:
        com.CoInitializeEx()
    except OSError as exc:
        # RPC_E_CHANGED_MODE means this thread already initialized COM in another mode.
        if getattr(exc, "winerror", None) != -2147417850:
            raise
        return False
    return True


def installed_voices() -> dict[str, str]:
    """Return labels and IDs, never COM objects, across the tray/audio thread boundary."""
    choices = {}
    try:
        import comtypes.client

        owned = initialize_speech(comtypes)
        try:
            speaker = comtypes.client.CreateObject("SAPI.SpVoice")
            choices = {
                "system:" + token.Id: token.GetDescription().replace("&", "&&")
                for token in tokens(speaker)
            }
            del speaker
        finally:
            if owned:
                comtypes.CoUninitialize()
    except Exception:
        log.warning("Windows speech voice enumeration unavailable", exc_info=True)
    return choices


def set_speaker_voice(speaker, choice: str) -> None:
    if not choice.startswith("system:") or choice == "system:":
        return
    try:
        for token in tokens(speaker):
            if token.Id == choice[7:]:
                speaker.Voice = token
                return
    except Exception:
        log.warning("Could not select installed voice, using Windows default", exc_info=True)


def menu(tray, settings: dict, save: Callable, mouth, windows: bool):
    item = tray.MenuItem

    def choose(key):
        def apply(_icon, _item):
            configure(settings, key)
            save(settings)
        return apply

    def change_rate(value):
        def apply(_icon, _item):
            settings["speech_speed"] = value
            save(settings)
        return apply

    def option(key, label):
        return item(label, choose(key), checked=lambda _: selected(settings) == key, radio=True)

    def rate(value):
        return item(f"{value}%", change_rate(value), checked=lambda _: speed(settings) == value, radio=True)

    def can_preview():
        return not mouth.speaking and not mouth.confirmation.peek() and not mouth.window.active()

    def preview(_icon, _item):
        if can_preview():
            mouth.say("This is Astral. Your voice settings are ready.")

    system = installed_voices() if windows else {}
    online = []
    if os.environ.get("ASTRAL_ONLINE_VOICE") == "1":
        online.append(option("edge", "Edge (online)"))
    return tray.Menu(
        item("Preview voice", preview, enabled=lambda _: can_preview()),
        item("Speaking speed", tray.Menu(*(rate(n) for n in SPEEDS)),
             enabled=lambda _: selected(settings) != "edge" and (windows or selected(settings) in PACK or selected(settings) == MIX)),
        tray.Menu.SEPARATOR,
        item("Offline voice pack", tray.Menu(*(option(k, v) for k, v in PACK.items()))),
        option(MIX, "Custom mix"),
        option("system:", "Windows default" if windows else "System default"),
        *(option(key, label) for key, label in system.items()),
        *online,
    )
