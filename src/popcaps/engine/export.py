"""Exports: the captioned video, a transparent caption overlay, and SRT, VTT and ASS files."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from popcaps.engine import emoji as emoji_images
from popcaps.engine.ass import Compiled
from popcaps.engine.layout import display
from popcaps.engine.media import VideoInfo, filter_path, run_ffmpeg
from popcaps.engine.presets import Preset
from popcaps.engine.words import Word

FORMATS = {
    "mp4": "Video with captions (MP4)",
    "mov": "Transparent captions for editors (ProRes 4444 .mov)",
    "webm": "Transparent captions, small file (VP9 .webm)",
    "srt": "Subtitles (.srt)",
    "vtt": "Web subtitles (.vtt)",
    "ass": "Styled subtitles (.ass)",
}

Progress = Callable[[float], None] | None


def export(
    fmt: str,
    compiled: Compiled,
    words: list[Word],
    preset: Preset,
    video: Path,
    info: VideoInfo,
    out: Path,
    fonts_dir: Path,
    emoji_cache: Path,
    work_dir: Path,
    on_progress: Progress = None,
    quality: str = "high",
) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    if fmt == "srt":
        out.write_text(to_srt(compiled, words, preset), encoding="utf-8")
    elif fmt == "vtt":
        out.write_text(to_vtt(compiled, words, preset), encoding="utf-8")
    elif fmt == "ass":
        out.write_text(compiled.ass, encoding="utf-8")
    elif fmt in ("mp4", "mov", "webm"):
        ass_path = work_dir / "captions.ass"
        ass_path.write_text(compiled.ass, encoding="utf-8")
        _render(fmt, compiled, ass_path, video, info, out, fonts_dir, emoji_cache, on_progress, quality)
    else:
        raise ValueError(f"Unknown format {fmt}; choose from {', '.join(FORMATS)}")
    return out


def _render(
    fmt: str,
    compiled: Compiled,
    ass_path: Path,
    video: Path,
    info: VideoInfo,
    out: Path,
    fonts_dir: Path,
    emoji_cache: Path,
    on_progress: Progress,
    quality: str,
) -> None:
    transparent = fmt in ("mov", "webm")
    args: list[str] = []
    if transparent:
        args += [
            "-f",
            "lavfi",
            "-i",
            f"color=c=black@0.0:s={info.width}x{info.height}:r={info.fps:.3f}:d={info.duration:.3f},format=rgba",
        ]
    else:
        args += ["-i", str(video)]
    sub = f"ass={filter_path(ass_path)}:fontsdir={filter_path(fonts_dir)}" + (
        ":alpha=1" if transparent else ""
    )
    graph = [f"[0:v]{sub}[v0]"]
    last = "v0"
    inputs = 1
    for n, plan in enumerate(compiled.emoji):
        image = emoji_images.image_path(plan["emoji"], emoji_cache)
        if image is None:
            continue
        length = max(0.05, plan["end"] - plan["start"])
        args += ["-loop", "1", "-framerate", f"{info.fps:.3f}", "-t", f"{length:.3f}", "-i", str(image)]
        s, t0 = plan["size"], plan["start"]
        # Pop in: grow to 115% in 80 ms, settle to 100% by 160 ms.
        scale = (
            f"if(lt(t-{t0},0.08),max(4,(t-{t0})/0.08*{s * 1.15:.1f}),"
            f"if(lt(t-{t0},0.16),{s * 1.15:.1f}-(t-{t0}-0.08)/0.08*{s * 0.15:.1f},{s}))"
        )
        graph.append(f"[{inputs}:v]format=rgba,setpts=PTS+{t0}/TB,scale=w='{scale}':h=-1:eval=frame[e{n}]")
        graph.append(
            f"[{last}][e{n}]overlay=x='{plan['x']}-w/2':y='{plan['y']}-h/2':eval=frame:eof_action=pass"
            + (":format=auto" if transparent else "")
            + f"[v{n + 1}]"
        )
        last = f"v{n + 1}"
        inputs += 1
    args += ["-filter_complex", ";".join(graph), "-map", f"[{last}]"]
    if fmt == "mp4":
        crf = {"high": "17", "balanced": "20", "small": "24"}.get(quality, "17")
        args += [
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            crf,
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ]
    elif fmt == "mov":
        args += ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", "-vendor", "apl0"]
    else:
        args += [
            "-c:v",
            "libvpx-vp9",
            "-pix_fmt",
            "yuva420p",
            "-b:v",
            "0",
            "-crf",
            "30",
            "-row-mt",
            "1",
            "-deadline",
            "good",
            "-cpu-used",
            "4",
            "-auto-alt-ref",
            "0",
        ]
    args += ["-t", f"{info.duration:.3f}", str(out)]
    run_ffmpeg(args, info.duration, on_progress)


# ── subtitle files ───────────────────────────────────────────────────────────


def _cues(compiled: Compiled, words: list[Word], preset: Preset) -> list[tuple[float, float, str]]:
    cues = []
    for card in compiled.cards:
        group = [words[i] for i in card.indices]
        lines = [
            " ".join(
                display(group[j]["text"], preset.merged({"case": "none", "punctuation": True})) for j in line
            )
            for line in card.lines
        ]
        cues.append((card.start, card.end, "\n".join(lines)))
    return cues


def to_srt(compiled: Compiled, words: list[Word], preset: Preset) -> str:
    blocks = [
        f"{n}\n{_time(start, ',')} --> {_time(end, ',')}\n{text}"
        for n, (start, end, text) in enumerate(_cues(compiled, words, preset), 1)
    ]
    return "\n\n".join(blocks) + "\n"


def to_vtt(compiled: Compiled, words: list[Word], preset: Preset) -> str:
    blocks = [
        f"{_time(start, '.')} --> {_time(end, '.')}\n{text}"
        for start, end, text in _cues(compiled, words, preset)
    ]
    return "WEBVTT\n\n" + "\n\n".join(blocks) + "\n"


def _time(seconds: float, sep: str) -> str:
    ms = max(0, round(seconds * 1000))
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"
