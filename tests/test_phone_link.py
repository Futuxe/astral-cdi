# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Phone link: only the paired phone gets in from off the PC; shared history."""

from __future__ import annotations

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
