"""Isolated browser fixture. Run via uvicorn only in the browser test process."""
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse

from astral.server import device_blocks as db

app = FastAPI()
temp = tempfile.TemporaryDirectory()
board = db.DeviceBoard(Path(temp.name) / "test.json")


def mock_api(path, payload=None):
    devices = [
        dict(entity_id="cover.garage", state="open", attributes={
            "friendly_name": "Garage door", "device_class": "garage", "supported_features": 11}),
        dict(entity_id="binary_sensor.beam", state="off", attributes={
            "friendly_name": "Beam", "device_class": "safety"},
            last_reported=datetime.now(timezone.utc).isoformat()),
        dict(entity_id="light.desk", state="off", attributes={
            "friendly_name": "Test <img src=x onerror=alert()> lamp"}),
        dict(entity_id="fan.ac", state="on", attributes={"friendly_name": "Kitchen fan"}),
    ]
    if payload:
        return None
    if path == "states":
        return devices
    return next(d for d in devices if d["entity_id"] == path.split("/")[-1])


@app.get("/preview/{mode}")
def preview(mode):
    board.path.unlink(missing_ok=True)
    board.pending.clear()
    os.environ.update(ASTRAL_HA_URL="https://test.invalid" if mode == "live" else "",
                      ASTRAL_HA_TOKEN="test" if mode == "live" else "")
    return HTMLResponse("""<body><link rel="stylesheet" href="/styles.css"><dialog class="db"></dialog>
    <script type="module">import {mountDeviceBlocks} from '/test.mjs';
    mountDeviceBlocks(document.querySelector('dialog'),'/devices',{'Content-Type':'application/json'})
    </script></body>""")


@app.get("/styles.css")
def styles():
    return FileResponse("frontend/src/components/device-blocks.css")


@app.get("/test.mjs")
def js():
    return FileResponse("test-panel.mjs", media_type="text/javascript")


@app.get("/devices")
def snap():
    with patch.object(db, "_api", mock_api):
        return board.snapshot()


@app.post("/devices")
def change(edit: db.Edit):
    try:
        with patch.object(db, "_api", mock_api):
            return board.change(edit)
    except db.DeviceError as exc:
        raise HTTPException(409, str(exc)) from exc
