"""Exercise the actual board, its local API and voice tickets without hardware."""
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import httpx
from pydantic import ValidationError

from astral.server import device_blocks as db


class TestBlocks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.board = db.DeviceBoard(Path(temp.name) / "devices.json")
        self.env = patch.dict(os.environ, ASTRAL_HA_URL="", ASTRAL_HA_TOKEN="")
        self.env.start()
        self.addCleanup(self.env.stop)

    def change(self, op, **options):
        return self.board.change(db.Edit(revision=self.board._load()["revision"], op=op, **options))

    def test_simulator_persists_and_resets(self):
        self.assertEqual(self.board.snapshot()["links"], [])
        self.change("demo")
        plan = self.board.voice("hud", "Astral, close the studio door.")
        self.assertIn("simulated", plan["message"])
        self.assertIn("open", self.board.voice("hud", "Is the studio door closed?")["message"])
        self.assertIn("closed", self.board.answer("hud", plan["ticket"]))
        self.assertEqual(db.DeviceBoard(self.board.path).snapshot()["links"][0]["state"], "closed")
        self.change("reset")
        self.assertEqual(self.board.snapshot()["links"][0]["state"], "open")
        self.change("edit", entity="demo.light", name="Night lamp")
        self.assertIsNone(self.board.voice("hud", "Turn on desk light"))
        plan = self.board.voice("hud", "Please switch the night lamp on.")
        self.assertIn("is on", self.board.answer("hud", plan["ticket"]))
        self.change("detach", entity="demo.light")
        self.assertIsNone(self.board.voice("hud", "Turn off night lamp"))

    def test_exact_names_only(self):
        self.change("demo")
        for text in ("close it", "don't close studio door", "close studio door and open one",
                     "tell me how to close the studio door", "turn on light", "close door"):
            self.assertIsNone(self.board.voice("v", text))
        with self.assertRaises(db.DeviceError):
            self.board.voice("v", "unlock studio door")
        self.change("attach", name="Room sensor", entity="demo.sensor")
        self.assertIn("21", self.board.voice("v", "Check the room sensor")["message"])
        for name in ("Studio Door", "desk  LIGHT", "The room", "<img src=x>", "all"):
            with self.assertRaises(db.DeviceError):
                self.change("attach", name=name, entity="demo.fan")
        with self.assertRaises(db.DeviceError):
            self.change("prepare", entity="demo.sensor", action="on")
        with self.assertRaises(ValidationError):
            self.change("attach", url="https://invalid/", token="secret")
        with self.assertRaises(db.DeviceError):
            self.change("attach", name="Test", entity="../services/script")

    def test_use_once_expiry_and_channel_binding(self):
        self.change("demo")
        def plan():
            return self.change("prepare", entity="demo.door", action="close")["ticket"]
        ticket = plan()
        with self.assertRaises(db.DeviceError):
            self.board.answer("other", ticket)
        self.change("cancel", ticket=ticket)
        with self.assertRaises(db.DeviceError):
            self.change("confirm", ticket=ticket)
        ticket = plan()
        with patch.object(db.time, "monotonic", return_value=10**14), self.assertRaises(db.DeviceError):
            self.change("confirm", ticket=ticket)
        ticket = plan()
        self.change("prepare", entity="demo.door", action="stop")
        with self.assertRaises(db.DeviceError):
            self.change("confirm", ticket=ticket)
        ticket = plan()
        self.change("confirm", ticket=ticket)
        with self.assertRaises(db.DeviceError):
            self.change("confirm", ticket=ticket)

    def test_concurrent_edits_fail_closed(self):
        self.change("demo")
        draft = self.board.voice("hud", "Close studio door")
        old = self.board.snapshot()["revision"]
        self.change("edit", entity="demo.door", name="Other door")
        with self.assertRaises(db.DeviceError):
            self.board.change(db.Edit(op="detach", revision=old, entity="demo.door"))
        with self.assertRaises(db.DeviceError):
            self.board.answer("hud", draft["ticket"])

    def test_bridge_validation(self):
        os.environ["ASTRAL_HA_TOKEN"] = "secret"
        for origin in ("http://pi.local:8123", "https://x:pass@pi.local", "https://host/foo",
                       "https://host?key=value", "bad", "https://host:99999"):
            os.environ["ASTRAL_HA_URL"] = origin
            self.assertEqual(self.board.snapshot()["bridge"], "error")
        os.environ["ASTRAL_HA_URL"] = "http://127.0.0.1:8123"
        self.assertTrue(db._bridge())

    def setup_bridge(self):
        os.environ.update(ASTRAL_HA_URL="https://pi.example:8123", ASTRAL_HA_TOKEN="private-value")
        self.posts = []
        self.rows = {
            "cover.garage": dict(entity_id="cover.garage", state="open", attributes={
                "device_class": "garage", "supported_features": 11, "friendly_name": "Garage"}),
            "binary_sensor.beam": dict(entity_id="binary_sensor.beam", state="off",
                attributes={"device_class": "safety"}, last_reported=datetime.now(timezone.utc).isoformat()),
            "light.desk": dict(entity_id="light.desk", state="on", attributes={}),
            "fan.office": dict(entity_id="fan.office", state="off", attributes={}),
            "lock.front": dict(entity_id="lock.front", state="locked", attributes={}),
        }
        def handle(request):
            self.assertEqual(request.url.host, "pi.example")
            self.assertEqual(request.headers["Authorization"], "Bearer private-value")
            path = request.url.path
            if request.method == "POST":
                self.posts.append((path, request.content))
                return httpx.Response(200, json=[])
            if path == "/api/states":
                return httpx.Response(200, json=list(self.rows.values()))
            return httpx.Response(200, json=self.rows.get(path.split("/")[-1]))
        client = httpx.Client
        mock = patch.object(db.httpx, "Client", side_effect=lambda **kw:
                            client(transport=httpx.MockTransport(handle), **kw))
        mock.start()
        self.addCleanup(mock.stop)
        self.door = dict(entity="cover.garage", name="Garage", guard="binary_sensor.beam", protected=True)

    def test_live_allowlist_and_guard(self):
        self.setup_bridge()
        board = self.board.snapshot()
        self.assertEqual(board["bridge"], "online")
        for private in ("lock.front", "private-value", "pi.example"):
            self.assertNotIn(private, str(board))
        for options in ({"protected": False}, {"guard": ""}, {"guard": "light.desk"}):
            with self.assertRaises(db.DeviceError):
                self.change("attach", **(self.door | options))
        self.change("attach", **self.door)
        self.assertNotIn("private-value", self.board.path.read_text())
        plan = self.board.voice("hud", "Close the garage")
        self.assertTrue(plan["live"])
        self.rows["binary_sensor.beam"]["state"] = "on"
        with self.assertRaises(db.DeviceError):
            self.board.answer("hud", plan["ticket"])
        self.assertEqual(self.posts, [])
        self.board.voice("hud", "Stop the garage")
        self.assertEqual(self.posts.pop()[0], "/api/services/cover/stop_cover")
        self.rows["binary_sensor.beam"]["state"] = "off"
        plan = self.board.voice("hud", "Close the garage")
        self.assertIn("Sent", self.board.answer("hud", plan["ticket"]))
        self.assertEqual(self.posts, [("/api/services/cover/close_cover", b'{"entity_id":"cover.garage"}')])
        with self.assertRaises(db.DeviceError):
            self.board.answer("hud", plan["ticket"])

    def test_stop_with_lost_connection_still_cancels(self):
        self.setup_bridge()
        self.change("attach", **self.door)
        plan = self.board.voice("hud", "Close the garage")
        self.rows["cover.garage"]["state"] = "unavailable"
        with self.assertRaises(db.DeviceError):
            self.board.voice("hud", "Stop the garage")
        self.rows["cover.garage"]["state"] = "open"
        with self.assertRaises(db.DeviceError):
            self.board.answer("hud", plan["ticket"])
        self.assertFalse(self.posts)

    def test_two_clients_cannot_repeat_the_same_live_action(self):
        self.setup_bridge()
        self.change("attach", **self.door)
        voice = self.board.voice("hud", "Close the garage")
        button = self.change("prepare", entity="cover.garage", action="close")
        self.change("confirm", ticket=button["ticket"])
        with self.assertRaises(db.DeviceError):
            self.board.answer("hud", voice["ticket"])
        self.assertEqual(len(self.posts), 1)

    def test_missing_stale_or_unavailable_sensor(self):
        self.setup_bridge()
        self.change("attach", **self.door)
        for seconds in (-120, 120):
            self.rows["binary_sensor.beam"]["last_reported"] = (
                datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()
            with self.assertRaises(db.DeviceError):
                self.board.voice("c", "Close garage")
        del self.rows["binary_sensor.beam"]["last_reported"]
        with self.assertRaises(db.DeviceError):
            self.board.voice("c", "Close garage")
        self.rows["cover.garage"]["attributes"]["supported_features"] = 2
        self.assertEqual(self.board.snapshot()["links"][0]["state"], "unavailable")
        with self.assertRaises(db.DeviceError):
            self.board.voice("c", "Close garage")
        self.assertFalse(self.posts)

    def test_live_light_and_fan(self):
        self.setup_bridge()
        for domain, entity, action in (("light", "light.desk", "off"), ("fan", "fan.office", "on")):
            self.change("attach", entity=entity, name="Office " + domain)
            proposal = self.change("prepare", entity=entity, action=action)
            self.change("confirm", ticket=proposal["ticket"])
            self.assertEqual(self.posts.pop()[0], f"/api/services/{domain}/turn_{action}")
        os.environ["ASTRAL_HA_URL"] = "https://new-site.example"
        with self.assertRaises(db.DeviceError):
            self.board.voice("c", "Turn on office fan")
        self.assertFalse(self.posts)


if __name__ == "__main__":
    unittest.main()
