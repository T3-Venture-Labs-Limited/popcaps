"""Local speech-to-text with word timings (faster-whisper).

Runs on the GPU when the CUDA libraries are present (``pip install popcaps[gpu]`` installs
them), otherwise on the CPU. A vocabulary of names and brand words is passed to the model as
hotwords so they are spelled right first time.
"""

from __future__ import annotations

import glob
import logging
import os
import sys
import threading
from collections.abc import Callable
from pathlib import Path

from popcaps.engine.words import Word, make_word

logger = logging.getLogger(__name__)

MODELS = {
    "small": "small",
    "medium": "medium",
    "turbo": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "large": "large-v3",
}
DEFAULT_MODEL = "turbo"

_lock = threading.Lock()
_cache: dict[tuple[str, str], object] = {}
_gpu_checked = False


def _preload_cuda() -> None:
    """Load CUDA libraries installed as pip wheels (nvidia-cublas-cu12, nvidia-cudnn-cu12).

    ctranslate2 opens them by name, which only searches the system library path, so load
    them by full path first. Harmless when they are not installed.
    """
    global _gpu_checked
    if _gpu_checked:
        return
    _gpu_checked = True
    import ctypes

    for base in sys.path:
        for pattern in ("nvidia/cublas/lib/libcublas*.so*", "nvidia/cudnn/lib/libcudnn*.so*"):
            for lib in sorted(glob.glob(os.path.join(base, pattern))):
                try:
                    ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
                except OSError:
                    pass


def device_info() -> dict:
    """NVIDIA GPUs present, and whether the CUDA libraries faster-whisper needs can load."""
    try:
        import ctranslate2

        _preload_cuda()
        gpus = ctranslate2.get_cuda_device_count()
    except Exception:
        gpus = 0
    return {"gpus": gpus, "cuda_libraries": bool(gpus) and _cublas_loads()}


def _cublas_loads() -> bool:
    import ctypes

    for name in ("libcublas.so.12", "cublas64_12.dll"):
        try:
            ctypes.CDLL(name)
            return True
        except OSError:
            continue
    return False


def _model(name: str, cache_dir: Path, device: str):
    import warnings

    from faster_whisper import WhisperModel

    logging.getLogger("huggingface_hub").setLevel(logging.ERROR)
    warnings.filterwarnings("ignore", message=".*unauthenticated requests to the HF Hub.*")
    key = (name, device)
    if key not in _cache:
        compute = "float16" if device == "cuda" else "int8"
        _cache[key] = WhisperModel(
            MODELS.get(name, name), device=device, compute_type=compute, download_root=str(cache_dir)
        )
    return _cache[key]


def glossary(vocabulary: list[str] | None) -> str | None:
    """The vocabulary as a short punctuated sentence.

    Whisper copies the style of its prompt: a bare lower-case word list ("popcaps") makes it
    drop capitals and punctuation for the whole video. "Glossary: popcaps." keeps them.
    """
    terms = [v.strip() for v in vocabulary or [] if v and v.strip()]
    return f"Glossary: {', '.join(terms)}." if terms else None


def transcribe(
    audio,
    *,
    model: str = DEFAULT_MODEL,
    language: str | None = None,
    vocabulary: list[str] | None = None,
    cache_dir: Path,
    device: str = "auto",
    on_progress: Callable[[float], None] | None = None,
    offset: float = 0.0,
) -> tuple[list[Word], str]:
    """Words with timings, and the detected language. ``audio`` is 16 kHz mono float32."""
    duration = len(audio) / 16000
    hotwords = glossary(vocabulary)
    with _lock:
        for dev in ["cuda", "cpu"] if device == "auto" else [device]:
            try:
                if dev == "cuda":
                    _preload_cuda()
                    import ctranslate2

                    if ctranslate2.get_cuda_device_count() == 0:
                        continue
                whisper = _model(model, cache_dir, dev)
                segments, info = whisper.transcribe(
                    audio,
                    language=language or None,
                    word_timestamps=True,
                    vad_filter=True,
                    condition_on_previous_text=False,
                    hotwords=hotwords,
                )
                words: list[Word] = []
                for segment in segments:
                    for w in segment.words or []:
                        if w.word.strip():
                            words.append(make_word(w.word.strip(), w.start + offset, w.end + offset))
                    if on_progress and duration:
                        on_progress(min(1.0, segment.end / duration))
                return words, info.language
            except RuntimeError as exc:
                if dev == "cuda" and any(k in str(exc).lower() for k in ("cuda", "cublas", "cudnn")):
                    logger.warning("GPU transcription unavailable (%s); using the CPU", exc)
                    _cache.pop((model, "cuda"), None)
                    continue
                raise
    raise RuntimeError("No device available for transcription")


def resync(audio, start: float, end: float, text_words: list[str], **kwargs) -> list[Word] | None:
    """Re-time one caption line by transcribing just its audio, guided by the corrected words.

    Returns the corrected words with fresh timings, or None when the model hears a different
    number of words (the caller then keeps the estimated timings).
    """
    lo, hi = max(0, int((start - 0.15) * 16000)), int((end + 0.15) * 16000)
    heard, _ = transcribe(audio[lo:hi], vocabulary=text_words, offset=lo / 16000, **kwargs)
    if len(heard) != len(text_words):
        return None
    return [make_word(text, w["start"], w["end"]) for text, w in zip(text_words, heard, strict=True)]
