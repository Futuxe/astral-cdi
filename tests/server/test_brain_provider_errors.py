# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""A direct AI provider (ASTRAL_PROVIDER): signatures, retries, clear errors."""

import json
import threading
import time

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from astral.server import assistant_tools, astral_brain

GOOGLE = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
SIGNED = {"google": {"thought_signature": "abc"}}


def _call(**extra):
    fn = {"name": "get_weather", "arguments": '{"location": "Pune"}'}
    return {"index": 0, "id": "c1", "type": "function", "function": fn, **extra}


def _delta(delta) -> httpx.Response:
    line = "data: " + json.dumps({"choices": [{"delta": delta}]})
    return httpx.Response(200, text=f"{line}\n\ndata: [DONE]\n")


@pytest.fixture
def cloud(monkeypatch):
    """Answers each request with the next of `replies`. `local` is the local model's
    answer: a text, or the error it fails with. `start.slept` lists the waits."""

    def start(replies, url="https://ai.test/v1/chat/completions", key="k", local=None):
        sent = []
        start.slept = []

        def handler(request):
            if request.url.path.endswith("/api/chat"):
                if isinstance(local, int):
                    return httpx.Response(local)
                if isinstance(local, Exception):
                    raise local
                if local is None:
                    raise httpx.ConnectError("no local model")
                line = json.dumps({"message": {"content": local}, "done": True})
                return httpx.Response(200, text=line)
            sent.append(json.loads(request.content)["messages"])
            reply = replies.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return httpx.Response(reply) if isinstance(reply, int) else _delta(reply)

        def stream(method, url, timeout=None, **kw):
            client = httpx.Client(transport=httpx.MockTransport(handler))
            return client.stream(method, url, **kw)

        monkeypatch.setattr(astral_brain.httpx, "stream", stream)
        real_sleep = time.sleep

        def sleeper(seconds):
            # Astral's own daemon threads sleep on their schedule, not this request's:
            # counting theirs made the retry list depend on when the test ran.
            if threading.current_thread().name.startswith("astral-"):
                real_sleep(seconds)
            else:
                start.slept.append(seconds)

        monkeypatch.setattr(astral_brain.time, "sleep", sleeper)
        monkeypatch.setattr(astral_brain, "_prefetch", lambda *a: None)
        monkeypatch.setattr(astral_brain, "_run_tool", lambda *a: "sunny")
        headers = {"Authorization": f"Bearer {key}"}
        monkeypatch.setattr(astral_brain, "_endpoint", lambda m: (url, headers, m))
        return sent

    return start


def _post(path: str) -> httpx.Response:
    app = FastAPI()
    app.include_router(astral_brain.astral_router)
    body = {
        "conversation_id": "t-provider",
        "messages": [{"role": "user", "content": "how does the sky look"}],
    }
    client = TestClient(app, base_url="http://127.0.0.1:8000")
    return client.post(path, json=body)


def _ask() -> str:
    return _post("/v1/astral/reply/stream").text.strip()


def test_geminis_signature_goes_back_with_its_tool_call(cloud):
    """Without it Gemini 3 answers 400, so every answer that used a tool failed."""
    sent = cloud(
        [{"tool_calls": [_call(extra_content=SIGNED)]}, {"content": "Sunny."}], GOOGLE
    )
    assert _ask() == "Sunny."
    calls = [m["tool_calls"] for m in sent[1] if m.get("tool_calls")]
    assert [c[0]["extra_content"] for c in calls] == [SIGNED]


def test_a_call_from_another_model_gets_googles_stand_in():
    talk = [
        {"role": "user", "content": "hi"},
        {"role": "assistant", "tool_calls": [_call(extra_content=SIGNED), _call()]},
    ]
    plain = astral_brain._unsigned(talk)
    first, second = astral_brain._signed(GOOGLE, plain)[1]["tool_calls"]
    assert first["extra_content"] == astral_brain._NO_SIGNATURE
    assert "extra_content" not in second  # only the first call carries it
    assert talk[1]["tool_calls"][0]["extra_content"] == SIGNED  # not changed in place


def test_other_providers_get_no_signature():
    talk = [{"role": "assistant", "tool_calls": [_call()]}]
    assert astral_brain._signed("https://api.openai.com/v1/chat", talk) == talk


def test_a_sleep_on_astrals_own_thread_is_not_the_requests_retry(cloud):
    """The server's daemon threads sleep every 15 s. Counted as this request's waits,
    they turned two retries into three on CI, where a lifespan test had started them."""
    cloud([503, 503, {"content": "Hello."}], local=404)
    assert _ask() == "Hello." and cloud.slept == [1, 2]
    thread = threading.Thread(
        target=astral_brain.time.sleep, args=(0,), name="astral-scheduler"
    )
    thread.start()
    thread.join()
    assert cloud.slept == [1, 2]


@pytest.mark.parametrize("failure", [503, 500, httpx.ReadError("reset")])
@pytest.mark.parametrize("local", [None, 404])  # Ollama is off, or lacks the model
def test_a_busy_provider_is_asked_again_when_nothing_else_answers(
    cloud, failure, local
):
    sent = cloud([failure, failure, {"content": "Hello."}], local=local)
    assert _ask() == "Hello." and len(sent) == 3
    assert cloud.slept == [1, 2]


def test_a_local_model_that_runs_out_of_time_counts_as_no_answer(cloud):
    slow = httpx.ReadTimeout("timed out")
    sent = cloud([503, {"content": "Hi."}], local=slow)  # busy: asked again
    assert "Hi." in _ask() and len(sent) == 2
    cloud([429], local=slow)
    assert "usage limit" in _ask()
    cloud([httpx.ReadTimeout("timed out")], local=slow)
    assert "can't reach my AI brain" in _ask()


def test_the_local_model_says_it_was_too_slow(monkeypatch):
    def slow(*a, **kw):
        raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(astral_brain.httpx, "post", slow)
    monkeypatch.setattr(astral_brain.httpx, "stream", slow)
    with pytest.raises(astral_brain._NoBrain, match="took too long"):
        astral_brain._local([])
    with pytest.raises(astral_brain._NoBrain, match="took too long"):
        list(astral_brain._local_stream([]))


def test_a_local_answer_cut_off_halfway_is_not_started_again(monkeypatch):
    class _Half(httpx.SyncByteStream):
        def __iter__(self):
            yield json.dumps({"message": {"content": "Half"}}).encode() + b"\n"
            raise httpx.ReadTimeout("timed out")

    client = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, stream=_Half()))
    )
    monkeypatch.setattr(
        astral_brain.httpx,
        "stream",
        lambda m, u, timeout=None, **kw: client.stream(m, u, **kw),
    )
    said = []
    with pytest.raises(httpx.ReadTimeout):
        for text in astral_brain._local_stream([]):
            said.append(text)
    assert said == ["Half"]


def test_a_working_local_model_answers_without_waiting(cloud):
    sent = cloud([503], local="Hello from here.")
    assert _ask() == "Hello from here."
    assert len(sent) == 1 and cloud.slept == []


def test_a_brain_model_of_its_own_falls_back_without_waiting(cloud, monkeypatch):
    """Its own model, the provider's default, the local one: each asked once."""
    ask = astral_brain._chat_stream
    monkeypatch.setattr(
        astral_brain,
        "_chat_stream",
        lambda messages, own_browser=True, model="mine", *a, **kw: ask(
            messages, own_browser, model, *a, **kw
        ),
    )
    sent = cloud([503, 503], local="Hello from here.")
    assert _ask() == "Hello from here."
    assert len(sent) == 2 and cloud.slept == []


@pytest.mark.parametrize("key", ["k", ""])
def test_omniroute_is_never_retried_here(cloud, key):
    """It retries by itself, also when OMNIROUTE_API_KEY is set."""
    sent = cloud([503], f"{astral_brain.OMNIROUTE}/v1/chat/completions", key)
    _ask()
    assert len(sent) == 1 and cloud.slept == []


@pytest.mark.parametrize(
    "replies, key, said",
    [
        ([503] * 3, "k", "overloaded"),
        ([429], "k", "usage limit"),
        ([401], "k", "didn't accept the key"),
        ([401], "", "key is missing"),
        ([400], "k", "can't reach my AI brain"),
    ],
)
def test_without_a_brain_it_says_why(cloud, monkeypatch, replies, key, said):
    monkeypatch.setenv("ASTRAL_PROVIDER", "custom")
    sent = cloud(list(replies), key=key)
    assert said in _ask() and len(sent) == len(replies)  # only a busy one is retried


OMNIROUTE_CHAT = f"{astral_brain.OMNIROUTE}/v1/chat/completions"
PULL = f"ollama pull {astral_brain.LOCAL_MODEL}"


# A closed local port: refused at once, or on Windows only after the connect timeout.
closed_port = pytest.mark.parametrize(
    "down", [httpx.ConnectError("refused"), httpx.ConnectTimeout("timed out")]
)


@closed_port
def test_a_missing_offline_model_says_how_to_install_it(cloud, monkeypatch, down):
    """Also on the next question, which skips OmniRoute while it is known to be down."""
    sent = cloud([down], local=404)
    monkeypatch.setattr(astral_brain, "_endpoint", lambda m: (OMNIROUTE_CHAT, {}, m))
    assert PULL in _ask()
    assert PULL in _ask() and len(sent) == 1


@closed_port
def test_the_plain_reply_says_it_too_instead_of_a_bare_500(cloud, down):
    cloud([down], OMNIROUTE_CHAT, "", local=404)
    r = _post("/v1/astral/reply")
    assert r.status_code == 503 and PULL in r.json()["detail"]


def test_a_cloud_error_is_not_hidden_by_a_missing_offline_model(cloud):
    cloud([401], local=404)
    said = _ask()
    assert "didn't accept the key" in said and PULL not in said


@closed_port
def test_the_non_streamed_brain_skips_omniroute_after_a_closed_port(monkeypatch, down):
    asked = []

    def post(url, **kw):
        asked.append(url)
        if url == OMNIROUTE_CHAT:
            raise down
        answer = {"message": {"content": "Hello from here."}}
        return httpx.Response(200, json=answer, request=httpx.Request("POST", url))

    monkeypatch.setattr(astral_brain.httpx, "post", post)
    monkeypatch.setattr(astral_brain, "_endpoint", lambda m: (OMNIROUTE_CHAT, {}, m))
    for _ in range(2):
        astral_brain._chat([{"role": "user", "content": "hi"}], False)
    assert asked.count(OMNIROUTE_CHAT) == 1


def test_the_non_streamed_fallback_names_the_missing_model(monkeypatch):
    def post(url, **kw):
        return httpx.Response(404, request=httpx.Request("POST", url))

    monkeypatch.setattr(astral_brain.httpx, "post", post)
    with pytest.raises(astral_brain._NoLocalModel, match=PULL):
        astral_brain._local([{"role": "user", "content": "hi"}])


def test_another_local_error_is_not_called_a_missing_model(monkeypatch):
    def post(url, **kw):
        return httpx.Response(500, request=httpx.Request("POST", url))

    monkeypatch.setattr(astral_brain.httpx, "post", post)
    with pytest.raises(httpx.HTTPStatusError):
        astral_brain._local([{"role": "user", "content": "hi"}])


def test_shut_down_and_sleep_are_offered_as_different_choices():
    """A small model put the PC to sleep when asked to turn it off."""
    tools = {t["function"]["name"]: t["function"] for t in assistant_tools.TOOLS}
    action = tools["power"]["parameters"]["properties"]["action"]
    assert action["enum"] == ["sleep", "restart", "shut down"]
    assert "never 'sleep'" in tools["power"]["description"]


def test_the_reason_names_the_provider(monkeypatch):
    """The user must know which provider hit its limit, not just 'my AI provider'.

    The name only: the sentence is spoken, and ASTRAL_API_BASE can carry a login.
    """
    monkeypatch.setenv("ASTRAL_PROVIDER", "custom")
    monkeypatch.setenv("ASTRAL_API_BASE", "https://user:hunter2@api.moonshot.ai/v1")
    said = astral_brain._why_no_brain(RuntimeError("x"), {"Authorization": "Bearer k"})
    assert "custom provider" in said
    assert "api.moonshot.ai" not in said
    assert "hunter2" not in said

    monkeypatch.setenv("ASTRAL_PROVIDER", "nvidia")
    monkeypatch.delenv("ASTRAL_API_BASE", raising=False)
    said = astral_brain._why_no_brain(RuntimeError("x"), {"Authorization": "Bearer k"})
    assert "nvidia" in said

    monkeypatch.setenv("ASTRAL_PROVIDER", "")
    said = astral_brain._why_no_brain(RuntimeError("x"), {})
    assert "OmniRoute" in said


def test_omniroute_missing_or_empty_says_what_to_do(monkeypatch):
    """Seen with a new OmniRoute (400, no such model) and with none at all (#293)."""
    monkeypatch.delenv("ASTRAL_PROVIDER", raising=False)
    request = httpx.Request("POST", "http://127.0.0.1:20128/v1/chat/completions")
    empty = httpx.HTTPStatusError(
        "400", request=request, response=httpx.Response(400, request=request)
    )
    off = httpx.ConnectError("refused", request=request)
    assert "no AI set up" in astral_brain._why_no_brain(empty, {})
    assert "isn't running" in astral_brain._why_no_brain(off, {})
    assert "--setup" in astral_brain._why_no_brain(off, {})

    monkeypatch.setenv("ASTRAL_PROVIDER", "nvidia")
    said = astral_brain._why_no_brain(off, {"Authorization": "Bearer k"})
    assert "OmniRoute" not in said


@pytest.mark.parametrize(
    ("exc", "why"),
    [
        (httpx.ConnectError("x"), "Check your internet connection"),
        (httpx.ReadTimeout("x"), "took too long"),
        (
            httpx.HTTPStatusError(
                "x",
                request=httpx.Request("POST", "http://x"),
                response=httpx.Response(404),
            ),
            "error 404",
        ),
    ],
)
def test_the_message_says_why_the_provider_failed(monkeypatch, exc, why):
    monkeypatch.setenv("ASTRAL_PROVIDER", "nvidia")  # (#342)
    said = astral_brain._why_no_brain(exc, {"Authorization": "Bearer k"})
    assert "can't reach my AI brain (nvidia)" in said and why in said


def test_nvidia_rate_limit_falls_back_locally_without_resending(cloud, monkeypatch):
    from astral.request_tuning import NvidiaBackoff
    monkeypatch.setattr(astral_brain, "_NIM_LIMITS", NvidiaBackoff())
    sent = cloud([429], url="https://integrate.api.nvidia.com/v1/chat/completions", local="From Ollama.")
    assert _ask() == "From Ollama."
    assert _ask() == "From Ollama."
    assert len(sent) == 1 and not cloud.slept
