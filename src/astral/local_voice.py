"""Astral's optional offline English voice. Model downloads only during explicit setup."""
from __future__ import annotations

import hashlib
import os
import tempfile
import threading
import urllib.request
from functools import lru_cache
from pathlib import Path

BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = {
    "kokoro-v1.0.int8.onnx": (92361271, "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb"),
    "voices-v1.0.bin": (28214398, "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"),
}
DIR = Path.home() / ".astral" / "voices" / "george"
LOCK = threading.Lock()
DEFAULT_VOICE = "af_heart"


def valid(path: Path, size: int, digest: str) -> bool:
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as fp:
        return hashlib.file_digest(fp, "sha256").hexdigest() == digest


def download():
    DIR.mkdir(parents=True, exist_ok=True)
    for name, (size, digest) in FILES.items():
        dest = DIR / name
        if valid(dest, size, digest):
            continue
        print(f"Downloading {name} ({size // 1_000_000} MB)", flush=True)
        with tempfile.NamedTemporaryFile(dir=DIR, delete=False) as out:
            part = Path(out.name)
        try:
            with urllib.request.urlopen(BASE + name, timeout=90) as response, part.open("wb") as out:
                while data := response.read(1024 * 512):
                    if out.tell() + len(data) > size:
                        raise ValueError(f"{name} is larger than expected")
                    out.write(data)
            if not valid(part, size, digest):
                raise ValueError(f"Could not verify {name}")
            os.replace(part, dest)
        finally:
            part.unlink(missing_ok=True)


@lru_cache(maxsize=1)
def _load():
    if not all(valid(DIR/name, *spec) for name, spec in FILES.items()):
        return None
    from kokoro_onnx import Kokoro
    return Kokoro(*(str(DIR/name) for name in FILES))


def render(text: str, *, voice: str = DEFAULT_VOICE, speed: float = 1.0,
           second: str | None = None, percent: int = 0):
    with LOCK:
        engine = _load()
        if engine is None:
            return None
        language = "en-us" if voice.startswith("a") else "en-gb"
        if second and percent:
            if not 0 < percent < 100:
                raise ValueError("Mix percentage must be between 0 and 100")
            # Interpolate the styles before synthesis. Never layer two utterances.
            weight = percent / 100
            style = engine.get_voice_style(voice) * (1 - weight) + engine.get_voice_style(second) * weight
            return engine.create(text, voice=style, lang=language, speed=speed)
        return engine.create(text, voice=voice, lang=language, speed=speed)


if __name__ == "__main__":
    download()
    import soundfile as sf
    sample = render("Astral online. How can I help?", speed=1.1)
    if sample is None:
        raise SystemExit("Voice files unavailable")
    audio, rate = sample
    if len(audio) < rate or max(abs(audio)) < 0.01:
        raise SystemExit("Voice test failed")
    sf.write(DIR / "Astral-voice.wav", audio, rate)
    print("Voice OK", rate, len(audio), DIR / "Astral-voice.wav")
