# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Phone link: only the paired phone gets in from off the PC; shared history."""

from __future__ import annotations

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from astral import phone_link

LOCAL = {"origin": "http://localhost:5173", "host": "localhost"}
PHONE = {"origin": "http://tauri.localhost", "host": "pc.tail1234.ts.net"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    from astral.server import astral_brain

    monkeypatch.setattr(phone_link, "KEY", tmp_path / "phone.key")
    monkeypatch.setenv("ASTRAL_HOME", str(tmp_path))
    monkeypatch.setattr(phone_link, "tailscale", lambda *args, **kw: "{}")
    monkeypatch.setattr(astral_brain, "_tailnet_address", lambda: None)
    app = FastAPI()
    app.include_router(astral_brain.astral_router)

    @app.get("/v1/models")  # stands in for every non-Astral route
    def models():
        return {"ok": True}

    app.add_middleware(phone_link.guard_middleware)
    return TestClient(app)


def test_phone_needs_key_everywhere(client):
    # Not paired: the phone host is refused, on Astral and non-Astral routes.
    assert client.get("/v1/astral/history", headers=PHONE).status_code == 403
    assert client.get("/v1/models", headers=PHONE).status_code == 403
    # Relayed by tailscale serve with a local Host: still remote.
    relayed = {**LOCAL, "x-forwarded-for": "100.64.0.7"}
    assert client.get("/v1/models", headers=relayed).status_code == 403
    # The phone cannot pair itself; only this PC can.
    assert client.post("/v1/astral/phone", headers=PHONE).status_code == 403

    key = client.post("/v1/astral/phone", headers=LOCAL).json()["key"]
    good = {**PHONE, "x-astral-phone": key}
    assert client.get("/v1/astral/history", headers=good).status_code == 200
    assert client.get("/v1/models", headers=good).status_code == 200
    wrong = {**PHONE, "x-astral-phone": "x"}
    assert client.get("/v1/models", headers=wrong).status_code == 403
    # Still can't pair or unpair from the phone, even with the key.
    assert client.delete("/v1/astral/phone", headers=good).status_code == 403

    client.delete("/v1/astral/phone", headers=LOCAL)
    # Unpairing locks the phone out.
    assert client.get("/v1/models", headers=good).status_code == 403


def test_history_dedups_by_id(client):
    e = [
        {"id": "a1", "role": "user", "text": "hi", "from": "phone", "ts": 1},
        {"id": "a2", "role": "astral", "text": "Hello sir.", "from": "phone", "ts": 2},
        {"id": "bad", "role": "system", "text": "nope"},
    ]

    def add():
        r = client.post("/v1/astral/history", json={"entries": e}, headers=LOCAL)
        return r.json()["added"]

    assert add() == 2
    assert add() == 0  # same ids again: nothing stored twice
    got = client.get("/v1/astral/history", headers=LOCAL).json()["entries"]
    assert [x["text"] for x in got] == ["hi", "Hello sir."]
    assert got[0]["from"] == "phone"


def test_paired_phone_cannot_export_provider_credentials(client):
    key = client.post("/v1/astral/phone", headers=LOCAL).json()["key"]
    good = {**PHONE, "x-astral-phone": key}
    assert client.get("/v1/astral/phone", headers=good).json() == {"paired": True}
    for path in ("/v1/astral/phone/keys", "/v1/astral/phone/keys?paid=1"):
        assert client.get(path, headers=good).status_code == 404


def test_native_iphone_reads_the_board_and_history_until_revoked(client, monkeypatch):
    from astral.server import astral_brain as brain, self_dev

    monkeypatch.setattr(brain, "machine_stats", lambda: {
        "cpu": 24.2, "ram_used": 3.4, "ram_total": 32, "model": "local", "uptime_s": 190,
    })
    monkeypatch.setattr(brain, "recent_actions", lambda limit: [
        {"ts": 1234567890, "tool": "get_time", "result": "Done"}
    ])
    monkeypatch.setattr(self_dev, "board", lambda: {})
    monkeypatch.setattr(self_dev, "activity", lambda: [])
    key = client.post("/v1/astral/phone", headers=LOCAL).json()["key"]
    ios = {"host": "pc.tail1234.ts.net", "X-Astral-Phone": key}
    status = client.get("/v1/astral/stats", headers=ios)
    assert status.status_code == 200 and status.json()["actions"][0]["tool"] == "get_time"
    assert client.get("/v1/astral/history?limit=30", headers=ios).status_code == 200
    assert client.delete("/v1/astral/phone", headers=LOCAL).status_code == 200
    assert client.get("/v1/astral/stats", headers=ios).status_code == 403
    assert client.get("/v1/astral/history?limit=30", headers=ios).status_code == 403


class FakeTailscale:
    """Answers like the real command line; `serve --bg` works unless `says` is set."""

    def __init__(self, monkeypatch, tmp_path, proxy=None, says=""):
        self.proxy, self.says, self.ran = proxy, says, []
        monkeypatch.setattr(phone_link, "KEY", tmp_path / "phone.key")
        monkeypatch.setattr(phone_link, "tailscale", self)
        monkeypatch.setattr(phone_link, "_is_astral", lambda port: False)

    def __call__(self, *args, timeout=5):
        if args == ("serve", "status", "--json"):
            web = {"pc.tail1.ts.net:443": {"Handlers": {"/": {"Proxy": self.proxy}}}}
            return json.dumps({"Web": web} if self.proxy else {})
        self.ran.append(args)
        if args[-1] == "off":
            self.proxy = None
        elif not self.says:
            self.proxy = f"http://127.0.0.1:{args[-1]}"
        return self.says


def test_pairing_uses_the_port_astral_runs_on(client, monkeypatch, tmp_path):
    from astral.server import astral_brain

    ts = FakeTailscale(monkeypatch, tmp_path)
    monkeypatch.setattr(astral_brain, "_tailnet_address", lambda: "https://pc.ts.net")
    client.base_url = "http://localhost:8179"
    said = client.post("/v1/astral/phone", headers=LOCAL).json()
    assert (said["port"], said["link"]) == (8179, {"state": "ready"})
    assert ts.proxy == "http://127.0.0.1:8179"
    client.delete("/v1/astral/phone", headers=LOCAL)
    assert ts.proxy is None  # unpairing closes the way in again


def test_the_address_follows_a_new_port(monkeypatch, tmp_path):
    ts = FakeTailscale(monkeypatch, tmp_path)
    phone_link.follow_port(8000)
    assert ts.ran == []  # never paired: Tailscale is left alone
    phone_link.pair()
    phone_link.serve(8000)
    phone_link.follow_port(8000)
    assert len(ts.ran) == 1
    monkeypatch.setattr(phone_link, "_is_astral", lambda port: True)
    phone_link.follow_port(8001)  # a second Astral while the first still runs
    assert ts.proxy.endswith(":8000")
    monkeypatch.setattr(phone_link, "_is_astral", lambda port: False)
    phone_link.follow_port(8001)
    assert ts.proxy.endswith(":8001")


def test_another_apps_address_is_left_alone(monkeypatch, tmp_path):
    ts = FakeTailscale(monkeypatch, tmp_path, proxy="http://127.0.0.1:3000")
    assert phone_link.serve(8000) == {"state": "taken"} and ts.ran == []
    phone_link.pair()
    phone_link.unpair()
    assert ts.proxy.endswith(":3000")
    assert phone_link.serve(8000) == {"state": "taken"}
    assert ts.ran == []  # never replace an unrelated route, even when idle


def test_a_manual_proxy_is_never_claimed_or_removed(monkeypatch, tmp_path):
    ts = FakeTailscale(monkeypatch, tmp_path, proxy="http://127.0.0.1:8000")
    phone_link.pair()
    assert phone_link.serve(8000) == {"state": "ready"}
    assert phone_link._served_port() is None
    phone_link.unpair()
    assert ts.ran == []
    assert ts.proxy == "http://127.0.0.1:8000"


def test_tailscale_wants_a_click_or_is_missing(monkeypatch, tmp_path):
    url = "https://login.tailscale.com/f/serve?node=abc123"
    FakeTailscale(monkeypatch, tmp_path, says=f"To enable, visit:\n\n  {url}\n")
    assert phone_link.serve(8000) == {"state": "allow", "url": url}

    def missing(*args, timeout=5):
        raise FileNotFoundError

    monkeypatch.setattr(phone_link, "tailscale", missing)
    assert phone_link.serve(8000) == {"state": "manual"}
    phone_link.pair()
    phone_link.unpair()
