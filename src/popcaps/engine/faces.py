"""Find where the speaker's face is, so captions can stay off it."""

from __future__ import annotations

import contextlib
import os
import subprocess
import urllib.request
from collections.abc import Iterator
from pathlib import Path

from popcaps.engine.media import ffmpeg_bin

SAMPLE_FPS = 1
MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/face_detector/"
    "blaze_face_short_range/float16/latest/blaze_face_short_range.tflite"
)
# Below this line the platforms draw captions, buttons and the account name.
LOWEST = 0.80
HIGHEST = 0.12


@contextlib.contextmanager
def _quiet_stderr() -> Iterator[None]:
    """MediaPipe's native code logs to stderr directly; mute it while detecting."""
    try:
        saved = os.dup(2)
    except OSError:
        yield
        return
    devnull = os.open(os.devnull, os.O_WRONLY)
    os.dup2(devnull, 2)
    try:
        yield
    finally:
        os.dup2(saved, 2)
        os.close(saved)
        os.close(devnull)


def sample_faces(video: Path, width: int, height: int, cache_dir: Path) -> list[dict]:
    """The largest face every second, as fractions of the frame: {"t", "x", "y", "w", "h"}."""
    os.environ.setdefault("GLOG_minloglevel", "2")
    os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
    with _quiet_stderr():
        return _sample(video, width, height, cache_dir)


def _sample(video: Path, width: int, height: int, cache_dir: Path) -> list[dict]:
    try:
        import mediapipe as mp
        import numpy as np
    except ImportError:
        return []
    scale_w = 640 if width >= height else round(640 * width / height)
    scale_h = round(scale_w * height / width)
    scale_w, scale_h = scale_w // 2 * 2, scale_h // 2 * 2
    detector = mp.tasks.vision.FaceDetector.create_from_options(
        mp.tasks.vision.FaceDetectorOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(_model(cache_dir))),
            min_detection_confidence=0.5,
        )
    )
    proc = subprocess.Popen(
        [
            ffmpeg_bin(),
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(video),
            "-vf",
            f"fps={SAMPLE_FPS},scale={scale_w}:{scale_h}",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    frame_bytes = scale_w * scale_h * 3
    faces: list[dict] = []
    try:
        assert proc.stdout is not None
        n = 0
        while len(raw := proc.stdout.read(frame_bytes)) == frame_bytes:
            frame = np.frombuffer(raw, dtype=np.uint8).reshape((scale_h, scale_w, 3))
            found = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=frame)).detections
            if found:
                box = max(found, key=lambda d: d.bounding_box.width * d.bounding_box.height).bounding_box
                faces.append(
                    {
                        "t": n / SAMPLE_FPS,
                        "x": round(box.origin_x / scale_w, 4),
                        "y": round(box.origin_y / scale_h, 4),
                        "w": round(box.width / scale_w, 4),
                        "h": round(box.height / scale_h, 4),
                    }
                )
            n += 1
    finally:
        if proc.stdout:
            proc.stdout.close()
        proc.wait()
        detector.close()
    return faces


def caption_position(faces: list[dict], preferred: float, caption_height: float) -> tuple[float, str]:
    """A caption centre (fraction from the top) near ``preferred`` that keeps clear of the face.

    Uses the area the face covers most of the time (10th to 90th percentile), so a brief
    head movement doesn't push captions around.
    """
    if not faces:
        return preferred, "no face found"
    tops = sorted(f["y"] for f in faces)
    bottoms = sorted(f["y"] + f["h"] for f in faces)
    face_top = tops[int(len(tops) * 0.1)]
    face_bottom = bottoms[min(len(bottoms) - 1, int(len(bottoms) * 0.9))]
    half, margin = caption_height / 2, 0.02
    if preferred + half < face_top - margin or preferred - half > face_bottom + margin:
        return preferred, "clear of the face"
    below = face_bottom + margin + half
    if below <= LOWEST:
        return round(below, 3), "moved below the face"
    above = face_top - margin - half
    if above >= HIGHEST:
        return round(above, 3), "moved above the face"
    return round(min(LOWEST, max(preferred, below)), 3), "face fills the frame; kept low"


def _model(cache_dir: Path) -> Path:
    path = cache_dir / "blaze_face_short_range.tflite"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(MODEL_URL, path)  # noqa: S310
    return path
