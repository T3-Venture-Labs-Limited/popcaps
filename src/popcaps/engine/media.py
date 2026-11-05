"""ffmpeg and ffprobe helpers."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path


class MediaError(RuntimeError):
    pass


# ── finding ffmpeg ───────────────────────────────────────────────────────────

OVERRIDE_ENV = "POPCAPS_FFMPEG"
# Homebrew's standard ffmpeg is built without libass, so it cannot draw captions. Its
# ffmpeg-full formula can. When the standard ffmpeg is installed too, ffmpeg-full is
# "keg-only": it sits in its own folder below, off the PATH.
HOMEBREW_DIRS = ("/opt/homebrew/opt/ffmpeg-full/bin", "/usr/local/opt/ffmpeg-full/bin")


@dataclass(frozen=True, slots=True)
class FFmpeg:
    ffmpeg: str | None
    ffprobe: str | None
    libass: bool  # can draw captions


def _candidates() -> list[str]:
    found: list[str] = []
    override = os.environ.get(OVERRIDE_ENV, "").strip()
    if override:
        path = Path(override).expanduser()
        found.append((shutil.which("ffmpeg", path=str(path)) or "") if path.is_dir() else str(path))
    found.append(shutil.which("ffmpeg") or "")
    prefix = os.environ.get("HOMEBREW_PREFIX")
    for folder in ([f"{prefix}/opt/ffmpeg-full/bin"] if prefix else []) + list(HOMEBREW_DIRS):
        found.append(shutil.which("ffmpeg", path=folder) or "")
    return [c for c in dict.fromkeys(found) if c and os.access(c, os.X_OK)]


def _has_libass(binary: str) -> bool:
    try:
        out = subprocess.run([binary, "-hide_banner", "-filters"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return False
    return " ass " in out.stdout


@cache
def find_ffmpeg() -> FFmpeg:
    """The ffmpeg to use: the first one that can draw captions, else any ffmpeg found."""
    candidates = _candidates()
    chosen = next((c for c in candidates if _has_libass(c)), None)
    libass = chosen is not None
    chosen = chosen or (candidates[0] if candidates else None)
    probe = None
    if chosen:
        probe = shutil.which("ffprobe", path=str(Path(chosen).parent)) or shutil.which("ffprobe")
    return FFmpeg(chosen, probe, libass)


def ffmpeg_bin() -> str:
    return find_ffmpeg().ffmpeg or "ffmpeg"


def ffprobe_bin() -> str:
    return find_ffmpeg().ffprobe or "ffprobe"


def install_hint() -> str:
    """How to get an ffmpeg that can draw captions on this system."""
    if sys.platform == "darwin":
        return "Run `brew install ffmpeg-full`, then restart popcaps; it is found automatically"
    if sys.platform.startswith("linux"):
        return f"Install your distribution's ffmpeg package (it includes libass), or set {OVERRIDE_ENV}"
    return f"Install an ffmpeg build that includes libass and set {OVERRIDE_ENV} to it"


@dataclass(frozen=True, slots=True)
class VideoInfo:
    width: int  # as displayed, after the rotation phones store in the file
    height: int
    duration: float
    fps: float
    has_audio: bool
    codec: str


def probe(path: Path) -> VideoInfo:
    try:
        result = subprocess.run(
            [ffprobe_bin(), "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        raise MediaError(f"Could not read {path.name}: {(exc.stderr or '').strip()[-300:]}") from exc
    data = json.loads(result.stdout)
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video" and not _is_cover(s)), None)
    if video is None:
        raise MediaError(f"{path.name} has no video stream")
    width, height = int(video.get("width") or 0), int(video.get("height") or 0)
    if abs(_rotation(video)) in (90, 270):
        width, height = height, width
    duration = float(data.get("format", {}).get("duration") or video.get("duration") or 0.0)
    return VideoInfo(
        width=width,
        height=height,
        duration=duration,
        fps=_fps(video.get("avg_frame_rate") or video.get("r_frame_rate") or "30/1"),
        has_audio=any(s.get("codec_type") == "audio" for s in streams),
        codec=str(video.get("codec_name") or ""),
    )


def _is_cover(stream: dict) -> bool:
    return bool((stream.get("disposition") or {}).get("attached_pic"))


def _rotation(stream: dict) -> int:
    for side in stream.get("side_data_list") or []:
        if "rotation" in side:
            return int(float(side["rotation"]))
    return int(float((stream.get("tags") or {}).get("rotate", 0) or 0))


def _fps(rate: str) -> float:
    try:
        num, _, den = rate.partition("/")
        value = float(num) / float(den or 1)
    except (ValueError, ZeroDivisionError):
        return 30.0
    return value if 1 <= value <= 240 else 30.0


def run_ffmpeg(
    args: list[str], duration: float = 0.0, on_progress: Callable[[float], None] | None = None
) -> None:
    """Run ffmpeg, reporting progress from 0 to 1 when ``duration`` is known."""
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-nostdin"]
    if on_progress and duration > 0:
        cmd += ["-progress", "pipe:1", "-stats_period", "0.5"]
    cmd += args
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    assert proc.stdout is not None
    for line in proc.stdout:
        if on_progress and line.startswith("out_time_us=") and duration > 0:
            try:
                on_progress(min(1.0, int(line.split("=", 1)[1]) / 1e6 / duration))
            except ValueError:
                pass
    stderr = proc.stderr.read() if proc.stderr else ""
    if proc.wait() != 0:
        raise MediaError(f"ffmpeg failed: {stderr.strip()[-1500:]}")


def filter_path(path: Path) -> str:
    """Escape a path for use inside an ffmpeg filter argument."""
    return str(path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'").replace(",", "\\,")


def extract_audio(video: Path, out: Path) -> Path:
    run_ffmpeg(["-i", str(video), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(out)])
    return out


def load_wav(path: Path):
    """16 kHz mono PCM as float32 (decoded here to avoid PyAV version drift)."""
    import wave

    import numpy as np

    with wave.open(str(path), "rb") as wav:
        frames = wav.readframes(wav.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def waveform(audio, points_per_second: int = 50) -> list[float]:
    """Peak levels (0–1) for drawing the waveform under the timeline."""
    import numpy as np

    step = max(1, 16000 // points_per_second)
    usable = len(audio) // step * step
    if usable == 0:
        return []
    peaks = np.abs(audio[:usable]).reshape(-1, step).max(axis=1)
    top = float(np.percentile(peaks, 99)) or 1.0
    return [round(min(1.0, float(v) / top), 3) for v in peaks]
