import subprocess
from pathlib import Path

import pytest

from popcaps.engine.media import ffmpeg_bin
from popcaps.engine.words import make_word


@pytest.fixture(autouse=True)
def popcaps_home(tmp_path: Path, monkeypatch) -> Path:
    home = tmp_path / "home"
    monkeypatch.setenv("POPCAPS_HOME", str(home))
    for key in ("OPENROUTER_API_KEY", "POPCAPS_VOCABULARY", "POPCAPS_DEFAULT_PRESET"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("POPCAPS_FACE_AWARE", "0")
    return home


@pytest.fixture
def fake_transcribe(monkeypatch):
    """Transcription without a model: fixed words, recording what it was asked."""
    calls: list[dict] = []

    def transcribe(audio, **kwargs):
        calls.append(kwargs)
        if kwargs.get("on_progress"):
            kwargs["on_progress"](1.0)
        text = "stop scrolling this is how we made 300 dollars in one day"
        return [make_word(t, 0.1 + i * 0.25, 0.3 + i * 0.25) for i, t in enumerate(text.split())], "en"

    monkeypatch.setattr("popcaps.engine.transcribe.transcribe", transcribe)
    return calls


@pytest.fixture
def video(tmp_path: Path) -> Path:
    path = tmp_path / "My Clip.mp4"
    subprocess.run(
        [
            ffmpeg_bin(),
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=360x640:r=25:d=3.2",
            "-f",
            "lavfi",
            "-i",
            "sine=f=220:d=3.2",
            "-shortest",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            str(path),
        ],
        check=True,
    )
    return path
