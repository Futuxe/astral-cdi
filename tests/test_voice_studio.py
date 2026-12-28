"""Voice Studio runs without cloud credentials, a live mic or a playback device."""
import queue
import sys
import tempfile
import threading
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np

from astral import local_voice, tray_voice, voice_clips
from astral.voice_gate import CommandWindow, PendingAnswer


class TestWindow(unittest.TestCase):
    def test_single_use_and_expiry(self):
        now = [11.0]
        window = CommandWindow(lambda: now[0])
        self.assertFalse(window.take())
        window.open()
        now[0] = 16.9
        self.assertTrue(window.take())
        self.assertFalse(window.take())
        window.open()
        now[0] = 22.9
        self.assertFalse(window.active())
        self.assertFalse(window.take())
        window.open()
        window.close()
        self.assertFalse(window.take())

    def test_racing_consumers(self):
        window = CommandWindow()
        window.open()
        winners = []
        threads = [threading.Thread(target=lambda: winners.append(window.take())) for _ in range(10)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(sum(winners), 1)


class TestMix(unittest.TestCase):
    def test_blending_uses_both_styles_once(self):
        s = dict(mix_first="am_adam", mix_second="bf_emma", mix_percent=25, speech_speed=90)
        tray_voice.configure(s, tray_voice.MIX)
        a = np.array([1.0, 0.0], dtype=np.float32)
        b = np.array([0.0, 1.0], dtype=np.float32)
        with patch.object(local_voice, "_load") as load:
            engine = load.return_value
            engine.get_voice_style.side_effect = {"am_adam": a, "bf_emma": b}.__getitem__
            tray_voice.synthesize("Good morning", s)
            args = engine.create.call_args.kwargs
            self.assertEqual(engine.create.call_count, 1)
            np.testing.assert_array_equal(args["voice"], [0.75, 0.25])
            np.testing.assert_array_equal(a, [1.0, 0.0])
            self.assertEqual(args["speed"], 0.9)
            self.assertEqual(args["lang"], "en-us")
        tray_voice.configure(s, "system:")
        self.assertEqual(tray_voice.selected(s), "system:")
        tray_voice.configure(s, tray_voice.MIX)
        self.assertEqual(tray_voice.blend(s), ("am_adam", "bf_emma", 25))

    def test_invalid_profiles_fall_back_locally(self):
        for p in (False, 0, 101, [], "50"):
            settings = dict(mix_first="af_heart", mix_second="am_adam", mix_percent=p)
            self.assertEqual(tray_voice.blend(settings), ("bm_george", "bm_lewis", 35))


class TestClips(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.mono = np.linspace(-0.2, 0.2, 24000, dtype=np.float32)

    def test_roundtrip_and_reset(self):
        self.assertIsNone(voice_clips.load(self.path, "ready"))
        for key in ("startup", "ready"):
            voice_clips.save(self.path, key, (self.mono, 24000))
            array, rate = voice_clips.load(self.path, key)
            self.assertEqual(rate, 24000)
            self.assertEqual(array.dtype, np.float32)
            np.testing.assert_allclose(array, self.mono, atol=0.00004)
            voice_clips.save(self.path, key, None)
            self.assertIsNone(voice_clips.load(self.path, key))

    def test_invalid_or_incomplete_wav_falls_back(self):
        path = self.path / "ready.wav"
        path.write_bytes(b"not audio")
        self.assertIsNone(voice_clips.load(self.path, "ready"))
        voice_clips.save(self.path, "ready", (self.mono, 24000))
        path.write_bytes(path.read_bytes()[:-100])
        self.assertIsNone(voice_clips.load(self.path, "ready"))
        with self.assertRaises(ValueError):
            voice_clips.save(self.path, "../other", None)

    def test_decode_inputs(self):
        import soundfile as sf

        for ext in ("WAV", "FLAC", "MP3"):
            path = self.path / ("original." + ext)
            sf.write(path, np.stack([self.mono, self.mono], axis=1), 48000, format=ext)
            before = path.read_bytes()
            clip = voice_clips.decode(path, "startup")
            self.assertEqual(clip[1], 24000)
            self.assertLess(abs(clip[0].size - 12000), 1200)
            voice_clips.save(self.path / "copies", "startup", clip)
            self.assertEqual(path.read_bytes(), before)

    def test_silence_duration_corruption(self):
        payload = self.path / "input.wav"
        for samples in (np.zeros(24000), np.ones(100), np.ones(24000 * 4)):
            with wave.open(str(payload), "wb") as stream:
                stream.setparams((1, 2, 24000, 0, "NONE", ""))
                stream.writeframes((samples * 16000).astype("<i2").tobytes())
            with self.assertRaises(ValueError):
                voice_clips.decode(payload, "ready")
        self.assertIsNotNone(voice_clips.decode(payload, "startup"))
        payload.write_bytes(b"malformed")
        with self.assertRaises(ValueError):
            voice_clips.decode(payload, "startup")


class TestHandsFree(unittest.TestCase):
    def setUp(self):
        from astral import astral_desktop as desktop

        self.desktop = desktop
        self.s = dict(listening=True, pause_after_wake=True, pause_s=0.0)
        self.mouth = desktop.Mouth.__new__(desktop.Mouth)
        self.mouth.s = self.s
        self.mouth.window = CommandWindow()
        self.mouth.confirmation = PendingAnswer()
        self.mouth.q = queue.Queue()
        self.mouth.ready = queue.Queue()
        self.mouth.gen = 0
        self.mouth.synthesizing = self.mouth.busy = False
        self.mouth.last_spoke = 0.0
        self.mouth.said = []
        self.mouth._sapi = None
        self.called = threading.Event()
        self.app = SimpleNamespace(s=self.s, hud_listening=False, mouth=self.mouth,
                                   set_state=Mock(), brain=Mock())
        self.app.brain.ask.side_effect = lambda *a, **k: self.called.set()
        self.ears = desktop.Ears(self.app)
        self.silent = np.zeros((1280, 1), dtype=np.int16)
        self.input = Mock()
        self.input.read.return_value = (self.silent, False)
        self.owner = self.enterContext(patch.object(desktop, "owner_voice", return_value=True))

    def hear(self, text, ticket=None, following=False):
        stt = Mock()
        stt.transcribe.return_value = ([SimpleNamespace(text=text)], None)
        self.ears._hear(self.input, stt, [self.silent[:, 0]], 300.0, ticket, following=following)

    def test_wake_only_waits_for_playback(self):
        self.hear("Hi Astral!")
        speech = self.mouth.q.get_nowait()
        self.assertEqual(speech.cue, "ready")
        self.assertFalse(self.mouth.window.active())
        self.mouth._played(speech)
        self.assertTrue(self.mouth.window.active())
        self.assertFalse(self.mouth.preview("Preview"))
        self.app.brain.ask.assert_not_called()

    def test_disabled_and_unrecognized_wakes_are_ignored(self):
        self.s["pause_after_wake"] = False
        self.hear("Astral")
        self.s["pause_after_wake"] = True
        self.hear("time")
        self.hear("astrally")
        self.owner.return_value = False
        self.hear("Astral")
        self.assertTrue(self.mouth.q.empty())
        self.app.brain.ask.assert_not_called()

    def test_mute_and_interruption(self):
        speech = self.desktop.Speech(0, "Listening", cue="ready")
        self.s["listening"] = False
        self.mouth._played(speech)
        self.assertFalse(self.mouth.window.active())
        self.s["listening"] = True
        self.mouth.window.open()
        with patch.dict(sys.modules, {"sounddevice": Mock()}):
            self.mouth.stop()
        self.mouth._played(speech)
        self.assertFalse(self.mouth.window.active())
        self.app.hud_listening = True
        self.hear("Astral, give me the time")
        self.app.brain.ask.assert_not_called()

    def test_confirmation_does_not_accept_expired_or_replayed_ticket(self):
        self.hear("yes", ticket="expired")
        self.app.brain.ask.assert_not_called()
        self.mouth.confirmation.arm("active")
        self.hear("Astral, yes please", ticket="active")
        self.assertTrue(self.called.wait(1))
        self.hear("yes", ticket="active")
        self.app.brain.ask.assert_called_once_with("yes", ticket="active")

    def test_followup_cannot_authorize(self):
        for text in ("yes", "yes please", "Astral, yes", "no", "Astral"):
            self.hear(text, following=True)
        self.assertTrue(self.mouth.q.empty())
        self.app.brain.ask.assert_not_called()
        self.mouth.window.open()
        self.mouth._played(self.desktop.Speech(0, "Confirm?", ticket="specific"))
        self.assertFalse(self.mouth.window.active())
        self.mouth._played(self.desktop.Speech(0, "Listening", cue="ready"))
        self.assertFalse(self.mouth.window.active())

    def test_second_phrase_uses_only_one_window(self):
        self.mouth.window.open()
        self.s["pause_s"] = 0.16
        loud = np.full((1280, 1), 6000, dtype=np.int16)
        # Six silent frames close the wake burst, three more close a 160 ms
        # pause. All of these buffered samples arrive on the same clock tick.
        chunks = iter(([loud] + [self.silent] * 9) * 2)
        def read(_):
            result = next(chunks, None)
            if result is None:
                self.ears.restart.set()
                result = self.silent
            return result, False
        self.input.read.side_effect = read
        stt, wake = Mock(), Mock()
        stt.transcribe.return_value = ([SimpleNamespace(text="what time is it")], None)
        wake.transcribe.return_value = ([SimpleNamespace(text="what time is it")], None)
        clock = SimpleNamespace(time=lambda: 1000.0)
        with patch.dict(sys.modules, {"sounddevice": Mock()}), \
                patch.object(self.desktop, "time", clock), \
                patch.object(self.desktop.voice_id, "is_owner", return_value=True):
            self.ears._loop(self.input, wake, stt)
        self.assertTrue(self.called.wait(1))
        self.app.brain.ask.assert_called_once_with("what time is it", ticket=None)
        self.assertFalse(self.mouth.window.active())
        self.assertEqual(wake.transcribe.call_count, 1)
        self.assertEqual(stt.transcribe.call_count, 1)
        self.assertEqual(len(stt.transcribe.call_args.args[0]), 10 * self.desktop.CHUNK)

    def test_recordings_are_never_used_for_confirmations_or_chat(self):
        audio = np.zeros(4000), 24000
        with patch.object(self.desktop.voice_clips, "load", return_value=audio) as read, \
                patch.object(tray_voice, "synthesize", return_value="tts"):
            self.assertIs(self.mouth._audio(self.desktop.Speech(0, "Ready", cue="ready")), audio)
            self.assertEqual(self.mouth._audio(self.desktop.Speech(0, "Ready", ticket="yes")), "tts")
            self.assertEqual(self.mouth._audio(self.desktop.Speech(0, "Ready")), "tts")
            read.assert_called_once()


@unittest.skipUnless(sys.platform == "win32", "Windows Tk integration")
class TestStudio(unittest.TestCase):
    def test_preview_cancel_and_save(self):
        import tkinter as tk
        from astral import voice_studio

        root = tk.Tk()
        self.addCleanup(root.destroy)
        root.withdraw()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app = SimpleNamespace(s={}, mouth=Mock(), icon=Mock())
        save = Mock()
        studio = voice_studio.show(root, app, Path(tmp.name), save)
        root.update_idletasks()
        self.assertIs(voice_studio.show(root, app, Path(tmp.name), save), studio)
        studio.activate.set(True)
        studio.preview_mix()
        app.mouth.preview.assert_called_once()
        self.assertEqual(app.s, {})
        studio.win.destroy()
        save.assert_not_called()
        studio = voice_studio.show(root, app, Path(tmp.name), save)
        studio.paused.set(True)
        studio.activate.set(True)
        studio.amount.set(45)
        studio.apply()
        self.assertEqual(app.s["mix_percent"], 45)
        self.assertTrue(app.s["pause_after_wake"])
        self.assertEqual(tray_voice.selected(app.s), tray_voice.MIX)
        save.assert_called_once()
        app.icon.update_menu.assert_called_once()
