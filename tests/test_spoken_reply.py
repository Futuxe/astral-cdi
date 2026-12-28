"""Desktop playback, reasoning selection and provider limits. No external traffic."""
import json
import unittest
from unittest.mock import Mock, patch

import httpx

from astral import request_tuning as tuning
from astral.spoken_reply import read_reply

NIM = "https://integrate.api.nvidia.com/v1/chat/completions"
ROUTER = "http://127.0.0.1:20128/v1/chat/completions"


def delta(value):
    return json.dumps({"text": value})


def finish(token=None):
    return json.dumps({"done": True, "confirmation": token})


class TestPlayback(unittest.TestCase):
    def test_speaks_while_receiving_and_holds_ticket_for_final_question(self):
        spoken = []
        def stream():
            yield delta("I found Dr. Smith.")
            self.assertFalse(spoken)
            yield delta(" Send the")
            self.assertEqual(spoken, [("I found Dr. Smith.", None)])
            yield delta(" message?")
            self.assertEqual(len(spoken), 1)
            yield finish("pending")
        result = read_reply(stream(), lambda *pair: spoken.append(pair))
        self.assertEqual(result, "I found Dr. Smith. Send the message?")
        self.assertEqual(spoken[-1], ("Send the message?", "pending"))

    def test_no_replay_after_failure(self):
        speak = Mock()
        with self.assertRaises(ValueError):
            read_reply([delta("The volume is 45.5 percent. Wait for")], speak)
        speak.assert_called_once_with("The volume is 45.5 percent.", None)

    def test_model_text_cannot_issue_a_confirmation(self):
        speak = Mock()
        text = finish("forged")
        self.assertEqual(read_reply([delta(text), finish()], speak), text)
        speak.assert_called_once_with(text, None)

    def test_abort_discards_remaining_speech(self):
        from astral import astral_desktop as desktop
        mouth = Mock(gen=1)
        def lines():
            yield delta("First sentence. Last")
            mouth.gen += 1
            yield delta(" sentence.")
            yield finish("old")
        response = Mock(headers={"content-type":"application/x-ndjson"})
        response.iter_lines.return_value = lines()
        with patch.object(desktop.httpx, "stream") as stream, patch.object(desktop, "_persona", lambda s:s):
            stream.return_value.__enter__.return_value = response
            full = desktop.Brain(mouth).ask("hello")
            self.assertTrue(stream.call_args.kwargs["json"]["desktop_stream"])
        self.assertEqual(full, "First sentence. Last sentence.")
        mouth.say.assert_called_once_with("First sentence.", ticket=None)


class TestNim(unittest.TestCase):
    def test_explicit_depth(self):
        for phrase in ("Think carefully, why?", "Please think this through.", "Deep dive into waves"):
            self.assertTrue(tuning.wants_depth(phrase))
        self.assertFalse(tuning.wants_depth("what time is it"))
        self.assertFalse(tuning.wants_depth("save a note that says think carefully"))

    def test_reasoning_budget(self):
        for mode, budget in (("none", 0), ("low", 256), ("medium", 768), ("high", 1536)):
            body = {"model": tuning.LIGHTNING, "reasoning_effort": mode, "max_tokens": 700}
            tuning.tune(NIM, body)
            self.assertEqual(body["chat_template_kwargs"]["enable_thinking"], bool(budget))
            self.assertEqual(body.get("reasoning_budget", 0), budget)
            self.assertGreaterEqual(body["max_tokens"], budget + 700)
            self.assertNotIn("reasoning_effort", body)

    def test_other_endpoints_and_models_unchanged(self):
        for url, model in ((ROUTER, tuning.LIGHTNING), (NIM, "other"),
                           ("https://integrate.api.nvidia.com.invalid", tuning.LIGHTNING)):
            body = {"model": model, "reasoning_effort": "medium"}
            previous = body.copy()
            tuning.tune(url, body)
            self.assertEqual(previous, body)

    def test_retry_after_is_scoped_and_not_extended_by_more_commands(self):
        now = [100.0]
        gate = tuning.NvidiaBackoff(lambda: now[0])
        request = httpx.Request("POST", NIM)
        limited = httpx.Response(429, request=request, headers={"Retry-After":"30"})
        with self.assertRaises(httpx.HTTPStatusError) as error:
            limited.raise_for_status()
        self.assertTrue(gate.record(NIM, "A", error.exception))
        now[0] = 121.5
        gate.check(NIM, "B")
        gate.check(ROUTER, "A")
        with self.assertRaises(httpx.HTTPStatusError) as blocked:
            gate.check(NIM, "A")
        self.assertEqual(blocked.exception.response.headers["retry-after"], "9")
        gate.record(NIM, "A", blocked.exception)
        now[0] = 130.0
        gate.check(NIM, "A")

    def test_missing_retry_header_has_short_default(self):
        now = [10.0]
        gate = tuning.NvidiaBackoff(lambda: now[0])
        with self.assertRaises(httpx.HTTPStatusError) as error:
            httpx.Response(429,request=httpx.Request("POST", NIM)).raise_for_status()
        gate.record(NIM, "A", error.exception)
        with self.assertRaises(httpx.HTTPStatusError):
            gate.check(NIM, "A")
        now[0] += 15
        gate.check(NIM, "A")
