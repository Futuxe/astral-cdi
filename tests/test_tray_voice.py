"""Tray controls can be exercised without a real microphone or audio output."""
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from astral import local_voice, tray_voice


class Menu(tuple):
    SEPARATOR = object()

    def __new__(cls, *items):
        return super().__new__(cls, items)


class Item:
    def __init__(self, label, action, checked=None, radio=False, enabled=None):
        self.label = label
        self.action = action
        self.checked = checked
        self.enabled = enabled


class TrayVoiceTests(unittest.TestCase):
    def setUp(self):
        self.settings = {}
        self.save = Mock()
        self.mouth = Mock(speaking=False)
        self.mouth.window.active.return_value = False
        self.mouth.confirmation.peek.return_value = None
        self.tray = SimpleNamespace(Menu=Menu, MenuItem=Item)

    def test_default_and_invalid_pack_use_george(self):
        self.assertEqual(tray_voice.selected({}), "bm_george")
        for value in (None, {}, "not a voice", "edge"):
            self.assertEqual(tray_voice.selected({"pack_voice": value}), "bm_george")
        for value in (None, "0.5", 200, True, 80.0):
            self.assertEqual(tray_voice.speed({"speech_speed": value}), 100)

    @patch.dict(os.environ, {"ASTRAL_ONLINE_VOICE": "1"})
    def test_selecting_a_windows_voice_never_switches_to_edge(self):
        self.assertEqual(tray_voice.selected({"private_voice": False}), "edge")
        tray_voice.configure(self.settings, "system:myVoice")
        self.assertEqual(tray_voice.selected(self.settings), "system:myVoice")
        tray_voice.configure(self.settings, "system:")
        self.assertEqual(tray_voice.selected(self.settings), "system:")
        tray_voice.configure(self.settings, "bf_emma")
        self.assertEqual(tray_voice.selected(self.settings), "bf_emma")

    @patch.dict(os.environ, {"ASTRAL_ONLINE_VOICE": "0"})
    def test_edge_must_be_enabled(self):
        with self.assertRaises(ValueError):
            tray_voice.configure(self.settings, "edge")
        self.assertEqual(tray_voice.selected({"private_voice": False, "speech_mode": "edge"}), "system:")

    def test_windows_tokens_are_not_loaded_by_arbitrary_id(self):
        token = SimpleNamespace(Id="installed")
        speaker = SimpleNamespace(GetVoices=lambda: SimpleNamespace(Count=1, Item=lambda _: token), Voice=None)
        tray_voice.set_speaker_voice(speaker, "system:uninstalled")
        self.assertIsNone(speaker.Voice)
        tray_voice.set_speaker_voice(speaker, "system:installed")
        self.assertIs(speaker.Voice, token)

    def test_existing_com_mode_is_preserved(self):
        com = Mock()
        self.assertTrue(tray_voice.initialize_speech(com))
        existing = OSError("already initialized")
        existing.winerror = -2147417850
        com.CoInitializeEx.side_effect = existing
        self.assertFalse(tray_voice.initialize_speech(com))
        com.CoInitializeEx.side_effect = OSError("other failure")
        with self.assertRaises(OSError):
            tray_voice.initialize_speech(com)

    def test_pack_speeds_and_accents(self):
        with patch.object(local_voice, "_load") as load:
            for voice in tray_voice.PACK:
                local_voice.render("Sample", voice=voice, speed=1.1)
                load.return_value.create.assert_called_with(
                    "Sample", voice=voice, lang="en-gb" if voice[0] == "b" else "en-us", speed=1.1
                )
            load.return_value = None
            self.assertIsNone(local_voice.render("Sample"))

    def test_preview_blocked_during_speech_and_confirmation(self):
        menu = tray_voice.menu(self.tray, self.settings, self.save, self.mouth, False)
        preview = menu[0]
        self.mouth.confirmation.peek.return_value = "pending"
        self.assertFalse(preview.enabled(None))
        preview.action(None, None)
        self.mouth.confirmation.peek.return_value = None
        self.mouth.speaking = True
        preview.action(None, None)
        self.mouth.say.assert_not_called()
        self.mouth.speaking = False
        self.mouth.window.active.return_value = True
        preview.action(None, None)
        self.mouth.say.assert_not_called()
        self.mouth.window.active.return_value = False
        preview.action(None, None)
        self.mouth.say.assert_called_once()

    @patch.object(tray_voice, "installed_voices", return_value={"system:added": "My Voice"})
    def test_menu_changes_persist(self, _):
        menu = tray_voice.menu(self.tray, self.settings, self.save, self.mouth, True)
        rate = menu[1].action[-1]
        rate.action(None, None)
        self.assertTrue(rate.checked(None))
        self.assertEqual(tray_voice.speed(self.settings), 120)
        voice = next(i for i in menu if getattr(i, "label", "") == "My Voice")
        voice.action(None, None)
        self.assertTrue(voice.checked(None))
        self.assertEqual(tray_voice.selected(self.settings), "system:added")
        pack = menu[3].action[2]
        pack.action(None, None)
        self.assertTrue(pack.checked(None))
        self.assertFalse(voice.checked(None))
        self.assertEqual(tray_voice.selected(self.settings), "bf_emma")
        self.assertEqual(self.save.call_count, 3)

    @unittest.skipUnless(sys.platform == "win32", "Windows Speech API")
    def test_live_windows_tray_and_voice_catalog(self):
        import comtypes.client
        import pystray

        menu = tray_voice.menu(pystray, self.settings, self.save, self.mouth, True)
        self.assertTrue(any(str(i.text) == "Preview voice" for i in menu))
        speaker = comtypes.client.CreateObject("SAPI.SpVoice")
        voices = tray_voice.installed_voices()
        self.assertEqual(len(voices), speaker.GetVoices().Count)
        for key in list(voices)[:1]:
            tray_voice.set_speaker_voice(speaker, key)
            self.assertEqual(speaker.Voice.Id, key[7:])


if __name__ == "__main__":
    unittest.main()
