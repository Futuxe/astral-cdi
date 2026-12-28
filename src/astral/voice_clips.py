"""Short, local recordings for the Windows tray's startup and wake cues."""
from __future__ import annotations

import io
import os
import tempfile
import wave
from pathlib import Path

import numpy as np

LIMITS = {"startup": 8, "ready": 3}
MAX_BYTES = 8 * 1024 * 1024
RATE = 24000


def decode(path: Path, cue: str):
    """Bound the file and decoded duration before allocating playback buffers."""
    import soundfile as sf

    seconds = LIMITS[cue]
    if not path.is_file() or path.stat().st_size > MAX_BYTES:
        raise ValueError("Choose an audio file smaller than 8 MB.")
    with path.open("rb") as source:
        payload = source.read(MAX_BYTES + 1)
    if len(payload) > MAX_BYTES:
        raise ValueError("The clip is too large.")
    try:
        source = sf.SoundFile(io.BytesIO(payload))
    except (RuntimeError, ValueError) as exc:
        raise ValueError("Choose a readable WAV, MP3 or FLAC recording.") from exc
    with source:
        if source.format not in {"WAV", "WAVEX", "MP3", "MPEG", "FLAC"}:
            raise ValueError("Choose a WAV, MP3 or FLAC recording.")
        rate = source.samplerate
        if not (8000 <= rate <= 96000 and source.channels in (1, 2)):
            raise ValueError("Use mono or stereo audio between 8 and 96 kHz.")
        data = source.read(rate * seconds + 1, dtype="float32", always_2d=True)
    if not rate // 10 <= len(data) <= rate * seconds:
        raise ValueError(f"Choose between 0.1 and {seconds} seconds for this clip.")
    mono = data.mean(axis=1)
    if not np.isfinite(mono).all() or np.max(np.abs(mono)) < 0.001:
        raise ValueError("The clip is silent or contains invalid samples.")
    if rate != RATE:
        from scipy.signal import resample_poly
        mono = resample_poly(mono, RATE, rate)
    return np.clip(mono, -1.0, 1.0).astype(np.float32), RATE


def save(directory: Path, cue: str, clip) -> None:
    """Replace only the selected app copy, never the source recording."""
    if cue not in LIMITS:
        raise ValueError("Unknown voice cue")
    path = directory / (cue + ".wav")
    if clip is None:
        path.unlink(missing_ok=True)
        return
    samples, rate = clip
    if rate != RATE or samples.ndim != 1 or not RATE // 10 <= len(samples) <= RATE * LIMITS[cue]:
        raise ValueError("Invalid voice clip")
    directory.mkdir(parents=True, exist_ok=True)
    fd, filename = tempfile.mkstemp(dir=directory, suffix=".wav")
    try:
        with os.fdopen(fd, "wb") as stream, wave.open(stream, "wb") as output:
            output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            output.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
        os.replace(filename, path)
    finally:
        Path(filename).unlink(missing_ok=True)


def load(directory: Path, cue: str):
    if cue not in LIMITS:
        raise ValueError("Unknown voice cue")
    path = directory / (cue + ".wav")
    if not path.is_file():
        return None
    try:
        with wave.open(str(path), "rb") as source:
            count = source.getnframes()
            if (source.getframerate() != RATE or source.getnchannels() != 1
                    or source.getsampwidth() != 2 or not RATE // 10 <= count <= RATE * LIMITS[cue]):
                return None
            raw = source.readframes(count)
            if len(raw) != count * 2:
                return None
        samples = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32767
        return (samples, RATE) if np.max(np.abs(samples)) >= 0.0009 else None
    except (OSError, EOFError, wave.Error, ValueError):
        return None
