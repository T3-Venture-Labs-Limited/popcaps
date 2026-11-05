---
name: popcaps
description: Add animated word-by-word captions to a video with the popcaps CLI, and export SRT/VTT subtitles or a transparent caption overlay. Use when the user asks to caption or subtitle a video, add TikTok/Reels/Shorts style captions, burn in subtitles, or make captions like Submagic, Captions or CapCut.
---

# popcaps

popcaps is a local CLI and web app that transcribes a video on this computer and renders animated captions with ffmpeg.

## Before the first run

```bash
popcaps doctor --json
```

Every check with `"required": true` must be `"ok": true` (ffmpeg with libass). The first transcription downloads a speech model (0.5–3 GB).

## Caption a video

```bash
popcaps caption <video-or-link> --json --out <folder>
```

Options:

- `--preset <id>`: caption style. List them with `popcaps presets --json`. Good defaults: `punch` (bold, high energy), `karaoke` (calm, interviews and podcasts), `clean` (long talks), `subtitle` (landscape YouTube).
- `--format mp4,srt`: any of `mp4` (video with captions), `mov` (transparent captions, ProRes 4444), `webm` (transparent, small), `srt`, `vtt`, `ass`.
- `--vocab "Name, Brand, Jargon"`: words to spell right. Always pass names and brand words you know are in the video.
- `--language en`: skip language detection.
- `--emphasis auto|ai|off`: highlight key words automatically, with the user's OpenRouter model (`ai`, needs `popcaps config set openrouter_api_key <key>`), or not at all. `--no-emoji` with `ai` skips emoji.
- `--position 0.7`: caption height, 0 is the top and 1 the bottom. By default captions sit at the style's height and move off the speaker's face.
- `--quality high|balanced|small`, `--title`.

Progress goes to stderr; stdout is JSON:

```json
{
  "project_id": "c996e98b5024",
  "title": "interview",
  "language": "en",
  "duration_seconds": 15.0,
  "words": 33,
  "style": "punch",
  "files": [{"format": "mp4", "file": "/path/out/interview.mp4", "size": 8730037}]
}
```

## After captioning

- The user can open the project in the web app (`popcaps serve`, then http://127.0.0.1:8000) to fix words, timing and style, then export again with `popcaps export <project_id> --format mp4 --json`.
- `popcaps show <project_id> --json` returns the transcript with word timings.
- On failure the JSON has an `error` field with a plain-English reason; fix it and run again.
