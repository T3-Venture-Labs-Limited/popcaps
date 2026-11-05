"""Projects: a video, its transcript and its caption style. Used by the web app, CLI and worker.

Preparing a project imports the video (file or link), makes a light preview copy for the
browser, extracts the audio, transcribes it and finds the speaker's face. Exporting compiles
the captions with the engine and renders every requested format.
"""

from __future__ import annotations

import json
import logging
import re
import shutil
from pathlib import Path
from typing import Any

from popcaps import db
from popcaps.config import emoji_cache_dir, get_setting, models_dir, projects_dir, user_fonts_dir, vocabulary
from popcaps.engine import ass, export, faces, fonts, media, presets, transcribe
from popcaps.engine.presets import Preset
from popcaps.engine.words import clean, fix_overlaps, retime

logger = logging.getLogger(__name__)

VIDEO_SUFFIXES = (".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mts", ".3gp")


class ProjectError(RuntimeError):
    pass


# ── paths ────────────────────────────────────────────────────────────────────


def folder(project_id: str) -> Path:
    path = projects_dir() / project_id
    path.mkdir(parents=True, exist_ok=True)
    return path


def source_path(project_id: str) -> Path | None:
    return next((p for p in sorted(folder(project_id).glob("source.*"))), None)


def preview_path(project_id: str) -> Path:
    return folder(project_id) / "preview.mp4"


def audio_path(project_id: str) -> Path:
    return folder(project_id) / "audio.wav"


def peaks_path(project_id: str) -> Path:
    return folder(project_id) / "peaks.json"


def exports_dir(project_id: str) -> Path:
    path = folder(project_id) / "exports"
    path.mkdir(parents=True, exist_ok=True)
    return path


def font_dirs() -> tuple[Path, ...]:
    return (user_fonts_dir(),)


def merged_fonts_dir() -> Path:
    """libass takes one fonts folder: bundled and uploaded fonts are linked into one."""
    target = projects_dir().parent / "fonts-merged"
    target.mkdir(parents=True, exist_ok=True)
    wanted = {p.name: p for p in fonts.font_files(font_dirs())}
    for existing in target.iterdir():
        if existing.name not in wanted:
            existing.unlink()
    for name, path in wanted.items():
        link = target / name
        if not link.exists():
            try:
                link.symlink_to(path)
            except OSError:
                shutil.copy2(path, link)
    return target


# ── creating ─────────────────────────────────────────────────────────────────


def _title_from(name: str) -> str:
    stem = Path(name).stem if "://" not in name else name.rstrip("/").rsplit("/", 1)[-1]
    return re.sub(r"[_\-.]+", " ", stem).strip()[:80] or "Untitled video"


def create_from_file(
    path: Path, original_name: str, move: bool = False, run_here: bool = False
) -> dict[str, Any]:
    if path.suffix.lower() not in VIDEO_SUFFIXES:
        raise ProjectError(f"{original_name} doesn't look like a video ({', '.join(VIDEO_SUFFIXES)})")
    project = db.create_project(
        _title_from(original_name), original_name, default_preset_id(), {"vocabulary": vocabulary()}
    )
    target = folder(project["id"]) / f"source{path.suffix.lower()}"
    (shutil.move if move else shutil.copy2)(str(path), target)
    job = db.create_job(project["id"], "prepare", run_here=run_here)
    return {**db.get_project(project["id"]), "job_id": job["id"]}  # type: ignore[dict-item]


def create_from_url(url: str, run_here: bool = False) -> dict[str, Any]:
    if not re.match(r"^https?://", url.strip()):
        raise ProjectError("Paste a full link starting with http:// or https://")
    project = db.create_project(
        "Video from link", url.strip(), default_preset_id(), {"vocabulary": vocabulary()}
    )
    job = db.create_job(project["id"], "prepare", {"url": url.strip()}, run_here=run_here)
    return {**db.get_project(project["id"]), "job_id": job["id"]}  # type: ignore[dict-item]


def default_preset_id() -> str:
    wanted = get_setting("default_preset") or "punch"
    return wanted if style_preset(wanted) else "punch"


def delete(project_id: str) -> None:
    db.delete_project(project_id)
    shutil.rmtree(projects_dir() / project_id, ignore_errors=True)


# ── preparing ────────────────────────────────────────────────────────────────


def prepare(job: dict[str, Any]) -> None:
    project_id = job["project_id"]
    options = job.get("options") or {}

    def step(stage: str, progress: float) -> None:
        db.update_job(job["id"], stage=stage, progress=round(progress, 3))
        db.update_project(
            project_id, status="preparing", stage=stage, progress=round(progress, 3), error=None
        )

    if options.get("url") and source_path(project_id) is None:
        step("Downloading", 0.02)
        title = _download(options["url"], folder(project_id), lambda f: step("Downloading", 0.02 + f * 0.13))
        db.update_project(project_id, title=title)
    source = source_path(project_id)
    if source is None:
        raise ProjectError("The video file is missing")
    step("Reading the video", 0.15)
    info = media.probe(source)
    if not info.has_audio:
        raise ProjectError("This video has no sound, so there is nothing to caption")
    db.update_project(
        project_id, width=info.width, height=info.height, duration=info.duration, fps=info.fps, has_audio=1
    )
    step("Making a preview copy", 0.18)
    _make_preview(
        source, preview_path(project_id), info, lambda f: step("Making a preview copy", 0.18 + f * 0.12)
    )
    audio = media.load_wav(media.extract_audio(source, audio_path(project_id)))
    peaks_path(project_id).write_text(json.dumps(media.waveform(audio)))
    if not options.get("keep_words"):
        transcribe_project(project_id, audio, lambda f: step("Transcribing", 0.3 + f * 0.6), options)
    if get_setting("face_aware") != "0":
        step("Finding faces", 0.92)
        try:
            found = faces.sample_faces(preview_path(project_id), info.width, info.height, models_dir())
        except Exception as exc:  # face detection is a nice-to-have; never fail a project on it
            logger.warning("face detection failed: %s", exc)
            found = []
        db.update_project(project_id, faces=found)
    db.update_project(project_id, status="ready", stage=None, progress=1.0)


def transcribe_project(project_id: str, audio, on_progress, options: dict | None = None) -> None:
    project = db.get_project(project_id) or {}
    layout = project.get("layout") or {}
    options = options or {}
    model = options.get("model") or get_setting("whisper_model") or transcribe.DEFAULT_MODEL
    language = options.get("language", layout.get("language")) or get_setting("language") or None
    vocab = options.get("vocabulary", layout.get("vocabulary")) or vocabulary()
    words, detected = transcribe.transcribe(
        audio,
        model=model,
        language=language,
        vocabulary=[v.strip() for v in vocab if v and v.strip()],
        cache_dir=models_dir() / "whisper",
        device=get_setting("device") or "auto",
        on_progress=on_progress,
    )
    if not words:
        raise ProjectError("No speech was found in this video")
    db.update_project(project_id, words=words, language=detected, model=model)


def _make_preview(source: Path, out: Path, info: media.VideoInfo, on_progress) -> None:
    """A small H.264 copy every browser can play (phones often record HEVC)."""
    long_side = 1280
    scale = f"scale='if(gte(iw,ih),min({long_side},iw),-2)':'if(gte(iw,ih),-2,min({long_side},ih))'"
    media.run_ffmpeg(
        [
            "-i",
            str(source),
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            scale + ",format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "26",
            "-g",
            "30",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(out),
        ],
        info.duration,
        on_progress,
    )


def _download(url: str, target: Path, on_progress) -> str:
    try:
        import yt_dlp
    except ImportError as exc:  # pragma: no cover
        raise ProjectError("yt-dlp is not installed") from exc

    def hook(d: dict) -> None:
        if d.get("status") == "downloading" and d.get("total_bytes"):
            on_progress(d.get("downloaded_bytes", 0) / d["total_bytes"])

    options = {
        "outtmpl": str(target / "source.%(ext)s"),
        "format": "bv*[height<=1920]+ba/b[height<=1920]/bv*+ba/b",
        "merge_output_format": "mp4",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "progress_hooks": [hook],
        "ffmpeg_location": media.ffmpeg_bin(),
    }
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
    except Exception as exc:
        raise ProjectError(f"Could not download the video: {str(exc).splitlines()[0][:300]}") from exc
    return str(info.get("title") or "Video from link")[:80]


# ── style and compiling ──────────────────────────────────────────────────────


def style_preset(preset_id: str) -> Preset | None:
    if preset_id.startswith("my-"):
        saved = db.get_style(preset_id)
        return (
            Preset.from_dict({**saved["data"], "id": saved["id"], "name": saved["name"]}) if saved else None
        )
    return presets.get_builtin(preset_id)


def effective_preset(
    project: dict[str, Any], preset_id: str | None = None, style: dict | None = None
) -> Preset:
    base = style_preset(preset_id or project["preset_id"]) or presets.get_builtin("punch") or Preset()
    return base.merged(style if style is not None else project.get("style"))


def caption_position(
    project: dict[str, Any], preset: Preset, layout: dict | None = None
) -> tuple[float, str]:
    """Where captions sit: the user's choice, else the preset's, moved off the face when needed."""
    layout = layout if layout is not None else project.get("layout") or {}
    if layout.get("position") is not None:
        return float(layout["position"]), "set by you"
    if not project.get("faces") or not layout.get("face_aware", True):
        return preset.position, "preset"
    height = preset.size * preset.lines * 1.25
    return faces.caption_position(project["faces"], preset.position, height)


def compile_project(
    project: dict[str, Any],
    *,
    words: list | None = None,
    preset_id: str | None = None,
    style: dict | None = None,
    layout: dict | None = None,
) -> tuple[ass.Compiled, Preset, dict]:
    if not project.get("width"):
        raise ProjectError("This video is still being prepared")
    preset = effective_preset(project, preset_id, style)
    layout = layout if layout is not None else project.get("layout") or {}
    position, reason = caption_position(project, preset, layout)
    compiled = ass.compile_captions(
        clean(words if words is not None else project.get("words") or []),
        preset,
        project["width"],
        project["height"],
        position=position,
        emphasis=layout.get("emphasis", "auto"),
        font_dirs=font_dirs(),
    )
    return compiled, preset, {"position": position, "position_reason": reason}


# ── editing helpers ──────────────────────────────────────────────────────────


def edit_text(words: list[dict], start: int, end: int, text: str) -> list[dict]:
    """Replace words[start:end] with ``text``, keeping timings (see engine.words.retime).

    The words either side are included unchanged, so added words are timed between their
    real neighbours instead of spilling over the next caption.
    """
    left = words[start - 1] if start > 0 else None
    right = words[end] if end < len(words) else None
    replaced = retime(words[start:end], text, left=left, right=right)
    lo, hi = start - (left is not None), end + (right is not None)
    return fix_overlaps(clean(words[:lo] + replaced + words[hi:]))


def resync(project_id: str, start: int, end: int) -> list[dict]:
    """Re-time words[start:end] by transcribing just their audio."""
    project = db.get_project(project_id)
    if project is None:
        raise ProjectError("No such project")
    words = project["words"]
    if not (0 <= start < end <= len(words)):
        raise ProjectError("Those words are not in the transcript")
    audio = media.load_wav(audio_path(project_id))
    span = words[start:end]
    fresh = transcribe.resync(
        audio,
        span[0]["start"],
        span[-1]["end"],
        [w["text"] for w in span],
        model=get_setting("whisper_model") or transcribe.DEFAULT_MODEL,
        cache_dir=models_dir() / "whisper",
        device=get_setting("device") or "auto",
    )
    if fresh is None:
        raise ProjectError("Couldn't match those words to the audio. Nudge the timing by hand instead.")
    for old, new in zip(span, fresh, strict=True):
        old["start"], old["end"] = new["start"], new["end"]
    updated = fix_overlaps(words)
    db.update_project(project_id, words=updated)
    return updated


def ai_style(project_id: str, emoji: bool = True) -> list[dict]:
    from popcaps.engine import ai
    from popcaps.llm import get_llm

    project = db.get_project(project_id)
    if project is None:
        raise ProjectError("No such project")
    compiled, _, _ = compile_project(project)
    words = ai.suggest(project["words"], compiled.cards, get_llm(), emoji=emoji)
    layout = {**(project.get("layout") or {}), "emphasis": "auto"}
    db.update_project(project_id, words=words, layout=layout)
    return words


# ── exporting ────────────────────────────────────────────────────────────────


def run_export(job: dict[str, Any]) -> None:
    project = db.get_project(job["project_id"])
    if project is None:
        raise ProjectError("The project was deleted")
    if project["status"] != "ready":
        raise ProjectError("The video isn't ready yet")
    formats = [f for f in (job.get("options") or {}).get("formats", ["mp4"]) if f in export.FORMATS] or [
        "mp4"
    ]
    quality = (job.get("options") or {}).get("quality", "high")
    source = source_path(project["id"])
    if source is None:
        raise ProjectError("The original video file is missing")
    info = media.probe(source)
    compiled, preset, _ = compile_project(project)
    words = clean(project["words"])
    out_dir = exports_dir(project["id"]) / job["id"]
    work = folder(project["id"]) / "work"
    work.mkdir(exist_ok=True)
    fonts_dir = merged_fonts_dir()
    name = _slug(project["title"])
    heavy = [f for f in formats if f in ("mp4", "mov", "webm")]
    outputs = []
    for n, fmt in enumerate(formats):
        db.update_job(job["id"], stage=export.FORMATS[fmt])
        done = sum(1 for f in formats[:n] if f in heavy)

        def progress(fraction: float, done: int = done) -> None:
            if heavy:
                db.update_job(job["id"], progress=round((done + fraction) / len(heavy), 3))

        suffix = {"mov": "captions.mov", "webm": "captions.webm"}.get(fmt, fmt)
        path = export.export(
            fmt,
            compiled,
            words,
            preset,
            source,
            info,
            out_dir / f"{name}.{suffix}",
            fonts_dir,
            emoji_cache_dir(),
            work,
            progress,
            quality,
        )
        outputs.append({"format": fmt, "name": path.name, "size": path.stat().st_size})
        db.update_job(job["id"], outputs=outputs)
    db.update_job(job["id"], progress=1.0, stage=None)


def _slug(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "captions"


# ── worker ───────────────────────────────────────────────────────────────────


def run_job(job: dict[str, Any]) -> None:
    try:
        if job["kind"] == "prepare":
            prepare(job)
        elif job["kind"] == "transcribe":
            audio = media.load_wav(audio_path(job["project_id"]))

            def progress(f: float) -> None:
                db.update_job(job["id"], stage="Transcribing", progress=round(f, 3))
                db.update_project(job["project_id"], stage="Transcribing", progress=round(f, 3))

            db.update_project(job["project_id"], status="preparing", stage="Transcribing", progress=0)
            transcribe_project(job["project_id"], audio, progress, job.get("options"))
            db.update_project(job["project_id"], status="ready", stage=None, progress=1.0)
        elif job["kind"] == "export":
            run_export(job)
        db.update_job(job["id"], status="done", progress=1.0, stage=None)
    except Exception as exc:
        logger.exception("job %s failed", job["id"])
        message = str(exc) or exc.__class__.__name__
        db.update_job(job["id"], status="failed", error=message)
        if job["kind"] == "prepare":
            db.update_project(job["project_id"], status="failed", error=message)
        elif job["kind"] == "transcribe":  # the earlier transcript is still there to work with
            db.update_project(job["project_id"], status="ready", stage=None, error=message)


def run_next() -> str | None:
    job = db.claim_next_job()
    if job is None:
        return None
    run_job(job)
    return job["id"]
