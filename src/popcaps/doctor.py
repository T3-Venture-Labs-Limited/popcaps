"""Setup checks shown in Settings and by ``popcaps doctor``."""

from __future__ import annotations

import platform
import sys
from functools import cache

from popcaps.config import get_setting, models_dir
from popcaps.engine.media import find_ffmpeg, install_hint


def checks() -> list[dict]:
    results = [_ffmpeg(), _libass(), _model(), _gpu(), _faces(), _ai()]
    return results


def _check(name: str, label: str, ok: bool, detail: str, required: bool = True) -> dict:
    return {"name": name, "label": label, "ok": ok, "detail": detail, "required": required}


def _ffmpeg() -> dict:
    found = find_ffmpeg()
    if found.ffmpeg and found.ffprobe:
        return _check("ffmpeg", "FFmpeg", True, found.ffmpeg)
    return _check("ffmpeg", "FFmpeg", False, f"ffmpeg and ffprobe not found. {install_hint()}")


def _libass() -> dict:
    found = find_ffmpeg()
    if found.libass:
        return _check("captions", "Caption renderer", True, "ffmpeg has libass")
    if not found.ffmpeg:
        return _check("captions", "Caption renderer", False, "needs ffmpeg")
    detail = f"This ffmpeg can't draw captions (it has no libass). {install_hint()}"
    return _check("captions", "Caption renderer", False, detail)


def _model() -> dict:
    name = get_setting("whisper_model") or "turbo"
    cached = (
        any((models_dir() / "whisper").glob("models--*")) if (models_dir() / "whisper").exists() else False
    )
    detail = f"{name} model downloaded" if cached else f"{name} model downloads on first use (0.5–3 GB)"
    return _check("transcription", "Transcription", True, detail)


@cache
def _device() -> tuple[int, bool]:
    from popcaps.engine.transcribe import device_info

    info = device_info()
    return info["gpus"], info["cuda_libraries"]


def _gpu() -> dict:
    gpus, libraries = _device()
    if gpus and libraries:
        return _check("gpu", "GPU", True, f"{gpus} NVIDIA GPU, used for transcription", required=False)
    if gpus:
        detail = "NVIDIA GPU found, but its CUDA libraries are missing: run `uv sync --extra gpu` to use it"
        return _check("gpu", "GPU", False, detail, required=False)
    return _check("gpu", "GPU", False, "optional: transcription runs on the CPU", required=False)


def _faces() -> dict:
    try:
        import mediapipe  # noqa: F401
    except ImportError:
        if sys.platform == "darwin" and platform.machine() == "x86_64":
            detail = "not available on Intel Macs; captions use the style's position"
        else:
            detail = "optional: install mediapipe"
        return _check("faces", "Face detection", False, detail, required=False)
    on = get_setting("face_aware") != "0"
    return _check(
        "faces", "Face detection", on, "keeps captions off faces" if on else "turned off", required=False
    )


def _ai() -> dict:
    ok = bool(get_setting("openrouter_api_key"))
    detail = "AI picks emphasis words and emoji" if ok else "optional: add an OpenRouter key"
    return _check("ai", "AI styling", ok, detail, required=False)
