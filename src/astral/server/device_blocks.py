"""Local device graph. Only named, attached devices have a command path."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field

from astral.core.paths import get_config_dir


class DeviceError(Exception):
    """Message safe to show in the HUD and speak."""


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)
    op: Literal["attach", "edit", "detach", "prepare", "confirm", "cancel", "demo", "reset"]
    revision: str = Field(max_length=64)
    entity: str = Field("", max_length=180)
    name: str = Field("", max_length=40)
    guard: str = Field("", max_length=180)
    protected: bool = False
    action: Literal["", "on", "off", "close", "stop"] = ""
    ticket: str = Field("", max_length=80)


# No service names, URIs or templates come from natural language or the UI.
_SERVICES = {
    "door": {"close": "close_cover", "stop": "stop_cover"},
    "light": {"on": "turn_on", "off": "turn_off"},
    "fan": {"on": "turn_on", "off": "turn_off"},
    "sensor": {},
}
_DEMO = {
    "demo.door": ("Studio door", "door", "open"),
    "demo.light": ("Desk light", "light", "off"),
    "demo.fan": ("Ceiling fan", "fan", "off"),
    "demo.sensor": ("Room temperature", "sensor", "21 °C"),
}
_ENTITY = re.compile(r"(cover|light|fan|binary_sensor|sensor)\.[a-z0-9_]{1,160}")
# Home Assistant CoverEntityFeature.CLOSE | STOP
_CLOSE_AND_STOP = 2 | 8
_GUARD_TTL = 60
_APPROVAL_TTL = 30


def _bridge():
    url = os.getenv("ASTRAL_HA_URL", "").strip().rstrip("/")
    token = os.getenv("ASTRAL_HA_TOKEN", "").strip()
    if not url and not token:
        return None
    try:
        p = urlsplit(url)
        valid = (
            p.hostname and not (p.username or p.password or p.query or p.fragment or p.path)
            and (p.scheme == "https" or (p.scheme == "http" and p.hostname in {"127.0.0.1", "::1"}))
            and p.port != 0 and token and token.isascii() and token.isprintable()
        )
    except ValueError:
        valid = False
    if not valid:
        raise DeviceError("Check ASTRAL_HA_URL (HTTPS origin) and ASTRAL_HA_TOKEN on this PC.")
    return url, token


def _source():
    bridge = _bridge()
    if not bridge:
        raise DeviceError("Home Assistant is disconnected.")
    return hashlib.sha256(bridge[0].encode()).hexdigest()


def _api(path, payload=None):
    bridge = _bridge()
    if not bridge:
        raise DeviceError("Home Assistant is disconnected. Check the bridge on this PC.")
    url, token = bridge
    try:
        with httpx.Client(timeout=4, follow_redirects=False, trust_env=False) as client:
            response = client.request(
                "POST" if payload else "GET", url + "/api/" + path,
                headers={"Authorization": "Bearer " + token}, json=payload,
            )
            response.raise_for_status()
            if payload:
                return None
            return response.json()
    except (ValueError, httpx.HTTPError, httpx.InvalidURL):
        if payload:
            raise DeviceError("No confirmation from the bridge. Check the device before retrying.") from None
        raise DeviceError("Home Assistant unavailable. Check the address, certificate and token.") from None


def _describe(row):
    if not isinstance(row, dict):
        return None
    entity, attrs = row.get("entity_id"), row.get("attributes")
    if not isinstance(entity, str) or not _ENTITY.fullmatch(entity) or not isinstance(attrs, dict):
        return None
    domain = entity.split(".")[0]
    kind = {"cover": "door", "binary_sensor": "sensor"}.get(domain, domain)
    state = str(row.get("state") or "unknown")[:48]
    if kind == "door":
        features = attrs.get("supported_features")
        if (attrs.get("device_class") not in {"door", "garage"}
                or type(features) is not int or features & _CLOSE_AND_STOP != _CLOSE_AND_STOP):
            return None
    if domain == "sensor" and state not in {"unknown", "unavailable"}:
        state = (state + " " + str(attrs.get("unit_of_measurement") or "")[:12]).strip()
    return dict(entity=entity, kind=kind, state=state,
                label=str(attrs.get("friendly_name") or entity)[:64],
                safety=domain == "binary_sensor" and attrs.get("device_class") == "safety")


def _live(entity):
    if not _ENTITY.fullmatch(entity):
        raise DeviceError("Invalid device.")
    row = _api("states/" + entity)
    info = _describe(row)
    if not info or info["entity"] != entity or info["state"] in {"unavailable", "unknown"}:
        raise DeviceError("The device is unavailable or its capabilities changed.")
    return info, row


def _clear(guard):
    info, row = _live(guard)
    if not info["safety"] or info["state"] != "off":
        raise DeviceError("Closure blocked. Check the safety sensor and the doorway.")
    try:
        stamp = datetime.fromisoformat(row["last_reported"].replace("Z", "+00:00"))
        age = (datetime.now(timezone.utc) - stamp).total_seconds()
    except (KeyError, AttributeError, ValueError, TypeError, OverflowError):
        age = -1
    if not 0 <= age <= _GUARD_TTL:
        raise DeviceError("Closure blocked. The safety sensor needs a fresh report.")


def _key(name):
    return " ".join(name.lower().split()).removeprefix("the ")


def _parse(text):
    if not isinstance(text, str) or len(text) > 160:
        return None
    text = " ".join(text.lower().split()).rstrip(".!?")
    text = re.sub(r"^(?:(?:hey )?astral[, ]+)?(?:please )?", "", text)
    text = re.sub(r",? please$", "", text)
    for pattern, action in (
        (r"(?:status of|check|what is the status of|what's the status of) (.+)", "status"),
        (r"is (.+) (?:on|off|open|closed|running|stopped)", "status"),
        (r"(.+) status", "status"),
        (r"(close|stop|open|lock|unlock) (.+)", "verb"),
        (r"(?:turn|switch) (on|off) (.+)", "verb"),
        (r"(?:turn|switch) (.+) (on|off)", "suffix"),
    ):
        m = re.fullmatch(pattern, text)
        if m:
            if action == "verb":
                return _key(m[2]), m[1]
            return _key(m[1]), m[2] if action == "suffix" else action
    return None


class DeviceBoard:
    def __init__(self, path: Path | None = None):
        self.path = path or get_config_dir() / "devices.json"
        self.lock = threading.RLock()
        self.pending = {}

    def _load(self):
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if (not isinstance(data, dict) or not isinstance(data.get("revision"), str)
                    or not isinstance(data.get("links"), dict)
                    or not isinstance(data.get("demo"), dict)):
                raise ValueError
            return data
        except FileNotFoundError:
            return dict(revision="initial", links={}, demo={})
        except (ValueError, OSError):
            raise DeviceError("Cannot read devices.json. Check the Astral profile.") from None

    def _save(self, data):
        data["revision"] = secrets.token_hex(12)
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            raise DeviceError("Cannot update devices.json in the Astral profile.") from None
        self.pending.clear()

    def snapshot(self):
        with self.lock:
            data = self._load()
        library = {k: dict(entity=k, label=name, kind=kind, state=data["demo"].get(k, state))
                   for k, (name, kind, state) in _DEMO.items()}
        status, error = "offline", ""
        try:
            if _bridge():
                rows = _api("states")
                if not isinstance(rows, list):
                    raise DeviceError("Unexpected Home Assistant response.")
                for row in rows:
                    info = _describe(row)
                    if info:
                        library[info["entity"]] = info
                status = "online"
        except DeviceError as exc:
            status, error = "error", str(exc)
        links = []
        for entity, item in data["links"].items():
            info = library.get(entity, {})
            valid = info.get("kind") == item["kind"] and (
                entity in _DEMO or (status == "online" and item["source"] == _source())
            )
            links.append(dict(entity=entity, name=item["name"], kind=item["kind"],
                              guard=item["guard"], state=info["state"] if valid else "unavailable"))
        return dict(revision=data["revision"], links=links, library=list(library.values()),
                    bridge=status, error=error)

    def _attach(self, data, edit):
        links, entity = data["links"], edit.entity
        if (entity in links) != (edit.op == "edit"):
            raise DeviceError("Refresh the board and select the device again.")
        if edit.op == "attach" and len(links) >= 32:
            raise DeviceError("The board holds 32 blocks. Detach a block first.")
        name = " ".join(edit.name.split())
        if (not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9 ]{1,39}", name)
                or _key(name) in {"yes", "no", "cancel", "astral", "the", "all", "everything"}
                or name.lower().startswith("the ")):
            raise DeviceError("Use a short voice name with letters, numbers and spaces. Leave out “the”.")
        if any(_key(d["name"]) == _key(name) for k, d in links.items() if k != entity):
            raise DeviceError("That name is in use. Give each block a different voice name.")
        if entity in _DEMO:
            kind = _DEMO[entity][1]
        else:
            info, _ = _live(entity)
            kind = info["kind"]
        guard = ""
        if kind == "door" and entity not in _DEMO:
            if not edit.protected or not edit.guard.startswith("binary_sensor."):
                raise DeviceError("A protected door controller and a safety sensor are required.")
            _clear(edit.guard)
            guard = edit.guard
        links[entity] = dict(name=name, kind=kind, guard=guard,
                             source="" if entity in _DEMO else _source())

    def change(self, edit: Edit):
        with self.lock:
            data = self._load()
            if data["revision"] != edit.revision:
                raise DeviceError("The board changed. Refresh and try again.")
            if edit.op in {"attach", "edit"}:
                self._attach(data, edit)
            elif edit.op == "demo":
                for entity in ("demo.door", "demo.light"):
                    if entity not in data["links"]:
                        self._attach(data, Edit(op="attach", revision=edit.revision,
                                                entity=entity, name=_DEMO[entity][0]))
            elif edit.op == "detach":
                data["links"].pop(edit.entity, None)
                data["demo"].pop(edit.entity, None)
            elif edit.op == "reset":
                data["demo"].clear()
            elif edit.op == "cancel":
                self.pending.pop(edit.ticket, None)
                return {"message": "Cancelled."}
            elif edit.op == "prepare":
                return self._prepare(data, edit.entity, edit.action, "board")
            elif edit.op == "confirm":
                return self._confirm(data, edit.ticket, "board")
            self._save(data)
            return {"message": {"attach": "Block attached.", "edit": "Block updated.",
                                "detach": "Block detached.", "reset": "Simulator reset.",
                                "demo": "Demo connected. No hardware involved."}[edit.op]}

    def _check(self, data, entity, action):
        item = data["links"].get(entity)
        if not item:
            raise DeviceError("That block is no longer attached.")
        kind = item["kind"]
        if action != "status" and action not in _SERVICES[kind]:
            raise DeviceError("That action is not available on this block.")
        if entity in _DEMO:
            state = data["demo"].get(entity, _DEMO[entity][2])
        else:
            if item["source"] != _source():
                raise DeviceError("Home Assistant changed. Detach and reconnect this block.")
            info, _ = _live(entity)
            if info["kind"] != kind:
                raise DeviceError("Device type changed. Reconnect this block.")
            state = info["state"]
            if action == "close" and state == "open":
                _clear(item["guard"])
        if action == "close" and state != "open":
            raise DeviceError(f"{item['name']} is {state}. No close command sent.")
        return state

    def _retire(self, entity):
        self.pending = {k: v for k, v in self.pending.items() if v[2] != entity}

    def _prepare(self, data, entity, action, channel):
        if action == "stop":
            # Withdraw closure proposals even if the bridge is offline.
            self._retire(entity)
        state = self._check(data, entity, action)
        name = data["links"][entity]["name"]
        prefix = "Simulated " if entity in _DEMO else ""
        if action == "status" or action == state:
            return {"message": f"{prefix}{name} is {state}."}
        if action == "stop":
            return self._send(data, entity, action)
        verb = "Close" if action == "close" else "Turn " + action
        target = ("simulated " if prefix else "live ") + name
        warning = " Check that the doorway is clear." if not prefix and action == "close" else ""
        now = time.monotonic()
        self.pending = {k: v for k, v in self.pending.items() if v[0] > now and v[1] != channel}
        if len(self.pending) >= 64:
            raise DeviceError("Too many pending requests. Wait 30 seconds.")
        ticket = "dev-" + secrets.token_urlsafe(24)
        self.pending[ticket] = (now + _APPROVAL_TTL, channel, entity, action, data["revision"], state)
        return dict(ticket=ticket, message=f"{verb} {target}?{warning}", live=not prefix)

    def _confirm(self, data, ticket, channel):
        proposal = self.pending.get(ticket)
        if not proposal or proposal[1] != channel:
            raise DeviceError("That device request is no longer active.")
        deadline, _, entity, action, revision, state = self.pending.pop(ticket)
        if (revision != data["revision"] or time.monotonic() > deadline
                or self._check(data, entity, action) != state or time.monotonic() > deadline):
            raise DeviceError("The request expired or the device changed. Ask again.")
        self._retire(entity)
        return self._send(data, entity, action)

    def _send(self, data, entity, action):
        item = data["links"][entity]
        name = item["name"]
        if entity in _DEMO:
            if action != "stop":
                data["demo"][entity] = "closed" if action == "close" else action
                self._save(data)
            state = data["demo"].get(entity, _DEMO[entity][2])
            return {"message": f"Simulated {name} is {state}."}
        service = _SERVICES[item["kind"]][action]
        _api("services/" + entity.split(".")[0] + "/" + service, {"entity_id": entity})
        return {"message": f"Sent {action} to {name}. Check the device for its final state."}

    def voice(self, conv, text):
        command = _parse(text)
        if command is None or not self.path.exists():
            return None
        name, action = command
        with self.lock:
            data = self._load()
            for entity, item in data["links"].items():
                if _key(item["name"]) == name:
                    return self._prepare(data, entity, action, "voice:" + conv)
        return None

    def answer(self, conv, ticket):
        with self.lock:
            return self._confirm(self._load(), ticket, "voice:" + conv)["message"]


board = DeviceBoard()
