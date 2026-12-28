"""Offline Windows smoke test. No mic, messages, external actions or AI provider."""
import time
from types import SimpleNamespace
from unittest.mock import patch, Mock

import numpy as np
from astral import astral_desktop as desktop
from astral.server import astral_brain as brain

assert desktop._DEFAULTS["listening"] is False
assert brain._instant("test", "what time is it")
assert brain._YES.match("yes")
assert brain._NO.match("no")
mouth = Mock()
mouth.confirmation = desktop.PendingAnswer()
mouth.echo.return_value = False
app = SimpleNamespace(s={"listening":True,"pause_s":0.0}, hud_listening=False,
                      mouth=mouth, set_state=Mock(), brain=Mock())
ears = desktop.Ears(app)
frames = np.zeros(1280, dtype=np.int16)
stream = Mock()
stream.read.return_value = (frames.reshape((-1,1)), None)

def heard(text, ticket=None):
    stt = Mock()
    stt.transcribe.return_value = ([SimpleNamespace(text=text)], None)
    ears._hear(stream, stt, [frames], 300.0, ticket=ticket)
    time.sleep(0.05)

with patch.object(desktop, "owner_voice", return_value=True):
    heard("yes")
    heard("What time is it?")
    heard("Jarvis, stop")
    heard("Ultron, time")
    app.brain.ask.assert_not_called()
    heard("Astral, what time is it?")
    app.brain.ask.assert_called_once_with("what time is it?",ticket=None)
    app.brain.ask.reset_mock()
    mouth.confirmation.arm("123")
    heard("yes, and start music", "123")
    app.brain.ask.assert_not_called()
    heard("yes", "123")
    app.brain.ask.assert_called_once_with("yes", ticket="123")
    app.brain.ask.reset_mock()
    heard("yes", "123")
    app.brain.ask.assert_not_called()
    app.s["listening"] = False
    heard("Astral, what's the date?")
    app.brain.ask.assert_not_called()

assert desktop._WAKE_PREFIX.match("Astral, what time is it?")
print("Windows local clock, simulated speech, mute and confirmation checks passed")
