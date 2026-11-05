<div align="center">

# popcaps

**Free, open-source animated captions for your videos. Word-by-word captions for TikTok, Instagram Reels and YouTube Shorts, made on your own computer.**

An open-source, self-hosted alternative to Submagic, Captions and CapCut auto captions. No watermark, no credits, no account, no upload.

[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE)
[![Python 3.11–3.12](https://img.shields.io/badge/python-3.11%E2%80%933.12-black.svg)](pyproject.toml)
[![CI](https://github.com/T3-Venture-Labs-Limited/popcaps/actions/workflows/ci.yml/badge.svg)](https://github.com/T3-Venture-Labs-Limited/popcaps/actions/workflows/ci.yml)
[![Docker](https://img.shields.io/badge/docker-compose%20up-black.svg)](#quick-start)

[Quick start](#quick-start) · [Features](#features) · [Caption styles](#caption-styles) · [CLI and AI agents](#cli-and-ai-agents) · [FAQ](#faq) · [Contributing](#contributing)

![A video before and after popcaps: word-by-word captions with the spoken word highlighted](docs/demo.gif)

</div>

## What is popcaps?

popcaps adds the animated captions you see on TikTok, Reels and Shorts to any video. Drop in a video and it transcribes the speech on your computer with Whisper, times every word, and lays the words out as short captions that highlight as they are spoken. Fix any word, pick a style, and export a ready-to-post MP4, a transparent caption layer for your video editor, or subtitle files.

What you see in the editor is exactly what you export: the preview and the export are drawn by the same caption renderer.

![The popcaps editor: the video with live captions, the transcript as caption lines, and a waveform timeline](docs/screenshot.png)

Sibling projects: [clipyyy](https://github.com/T3-Venture-Labs-Limited/clipyyy) turns long videos into short clips, and [shortstock](https://github.com/T3-Venture-Labs-Limited/short-stock) turns scripts into stock-footage videos.

### Why popcaps

| | popcaps | Hosted caption apps |
|---|---|---|
| Price | Free and unlimited | Monthly subscription, usually with credit or minute limits |
| Watermark | Never | On free plans |
| Preview | Drawn by the same renderer as the export, so they match | Preview and export can differ |
| Fixing words | Edit text and timing stays; re-sync a line from the audio; nudge any word | Edits can knock captions out of sync |
| Names and brands | A vocabulary list spells them right first time | Fix them by hand every video |
| Exports | MP4, transparent ProRes 4444 or WebM overlay, SRT, VTT, ASS | Usually MP4, sometimes SRT |
| AI | Optional, with your own model; every choice is visible and undoable | Built in, often automatic |
| Your video | Never leaves your computer | Uploaded to their servers |
| Automation | JSON CLI and an agent skill | Web app, or a paid API |

## Features

- **Local transcription with word timings.** [faster-whisper](https://github.com/SYSTRAN/faster-whisper) in 90+ languages, on an NVIDIA GPU or the CPU. Long videos are fine.
- **A vocabulary list.** Names, brands and jargon are passed to the model so they come out spelled right.
- **15 caption styles.** Punch, Karaoke, Boxed, Neon, Comic, Subtitle and more, with pop, bounce and slide animations, a highlighted spoken word and emphasised key words. See them [below](#caption-styles).
- **Make it yours.** Change the font, size, colours, outline, words per caption, lines and animation; upload your own font and save your brand style.
- **An editor built for fixing.** Click any word to correct it, highlight it, add an emoji, nudge its timing or start a new caption after it. Edit a whole line as text. Undo everything.
- **Re-sync a line.** One click listens to that line again and re-times its words.
- **Captions that stay off faces.** popcaps finds the speaker's face and moves captions below or above it. Guides show where TikTok, Reels and Shorts put their buttons.
- **Optional AI highlights.** Your own model (any [OpenRouter](https://openrouter.ai) model) picks the words worth highlighting and adds a few emoji. Every choice shows up in the transcript where you can change it.
- **Every export you need.** A captioned MP4, a transparent caption-only video for Premiere, DaVinci Resolve, Final Cut or CapCut, and SRT, VTT and ASS subtitle files.
- **Links or files.** Upload from your phone or camera, or paste a YouTube, TikTok or Instagram link.
- **CLI for scripts and agents.** Caption a video in one command with JSON output.
- **No watermark, no credits, no limits.** MIT licensed.

## Caption styles

All 15 built-in styles, on the same frame. Every style is a small JSON file in [`src/popcaps/engine/presets/`](src/popcaps/engine/presets/), and you can [add your own](CONTRIBUTING.md#add-a-caption-style).

![The 15 built-in caption styles: Punch, Karaoke, Boxed, Clean, Spotlight, Bounce, Neon, Reveal, Comic, Headline, Subtitle, Sticker, Lowkey, Marker and Glass](docs/styles.png)

## Quick start

### Docker

```bash
git clone https://github.com/T3-Venture-Labs-Limited/popcaps
cd popcaps
docker compose up -d
```

Open http://localhost:8000 and drop in a video. Videos, captions and the speech model are kept in `./data`. The first video downloads the speech model (about 1.6 GB), which takes a few minutes.

### From source

Requires Python 3.11 or 3.12, Node 22+, [uv](https://docs.astral.sh/uv/) and ffmpeg with libass (Linux distribution packages include it; on a Mac see [below](#macos)).

```bash
git clone https://github.com/T3-Venture-Labs-Limited/popcaps
cd popcaps
uv sync
npm --prefix frontend ci && npm --prefix frontend run build
uv run popcaps serve
```

Open http://127.0.0.1:8000. Run `uv run popcaps doctor` to check your setup.

**Faster on an NVIDIA GPU:** `uv sync --extra gpu` installs the CUDA libraries, and transcription moves to the graphics card automatically.

### macOS

popcaps runs on Apple Silicon Macs with macOS 14 (Sonoma) or newer, and on Intel Macs with macOS 13 (Ventura) or newer. Install the tools with [Homebrew](https://brew.sh), then follow the steps above:

```bash
brew install ffmpeg-full uv node deno
```

- **Use `ffmpeg-full`, not `ffmpeg`.** Homebrew's standard `ffmpeg` is built without libass, so it can't draw captions. `ffmpeg-full` can. If you already have Homebrew's `ffmpeg`, `ffmpeg-full` is installed beside it rather than replacing it; popcaps finds it either way. `uv run popcaps doctor` shows which ffmpeg is used.
- **Browser:** Chrome, or Safari 17 or newer.
- **Intel Macs** get everything except keeping captions off faces: the face detector (MediaPipe) no longer supports them, so captions sit at the style's position.
- **Speed:** transcription runs on the processor, not the Mac's GPU. If it feels slow, choose Fast under Settings, Transcription.
- **Docker** works too, with Docker Desktop on both Apple Silicon and Intel.

## CLI and AI agents

Everything in the editor is also available from the command line. Every command accepts `--json`, so scripts and coding agents (Claude Code, Codex, Cursor and others) can caption videos directly.

```bash
# Caption a video in the Punch style and save it to ./out
popcaps caption interview.mp4 --preset punch --out ./out

# Spell names right, let your AI model pick highlights, and export subtitles too
popcaps caption podcast.mov --preset karaoke --vocab "Acme, OpenRouter" --emphasis ai --format mp4,srt

# A transparent caption layer for your editor, from a link
popcaps caption "https://www.youtube.com/watch?v=..." --format mov --json

popcaps presets                       # list caption styles
popcaps projects                      # list projects
popcaps export <project-id> --format mp4,vtt   # export again after editing in the web app
```

Example output:

```json
{
  "project_id": "c996e98b5024",
  "title": "interview",
  "language": "en",
  "duration_seconds": 15.0,
  "words": 33,
  "style": "punch",
  "files": [{ "format": "mp4", "file": "/home/you/out/interview.mp4", "size": 8730037 }]
}
```

[`skills/popcaps/SKILL.md`](skills/popcaps/SKILL.md) is a ready-made skill file for agents, and [`AGENTS.md`](AGENTS.md) maps the codebase.

## How it works

| Step | What happens |
|---|---|
| 1. Prepare | The video is copied into the project with a light preview copy for the browser. Phone videos keep their orientation. |
| 2. Transcribe | Whisper runs locally with word-level timestamps, guided by your vocabulary. |
| 3. Find faces | MediaPipe samples the video once a second so captions can stay clear of the speaker. |
| 4. Lay out | Words are grouped into short captions that break at sentences, commas and pauses, never on a dangling "to" or "the", and shrink to fit the frame. |
| 5. Compile | Captions become an ASS subtitle file with every animation. The editor previews it with [JASSUB](https://github.com/ThaUnknown/jassub) (libass compiled to WebAssembly). |
| 6. Export | ffmpeg burns the same ASS with libass, overlays colour emoji, and writes each format you chose. |

## Settings

Change settings in the web app under **Settings**, with `popcaps config set <key> <value>`, or with environment variables. Values saved in the app take priority.

| Setting | Environment variable | Used for |
|---|---|---|
| `whisper_model` | `POPCAPS_WHISPER_MODEL` | `small`, `medium`, `turbo` (default) or `large` |
| `language` | `POPCAPS_LANGUAGE` | Spoken language code; empty to detect |
| `vocabulary` | `POPCAPS_VOCABULARY` | Names and words to spell right, comma-separated |
| `device` | `POPCAPS_DEVICE` | `auto`, `cuda` or `cpu` |
| | `POPCAPS_FFMPEG` | Path to the ffmpeg to use, or its folder (optional; found automatically) |
| `default_preset` | `POPCAPS_DEFAULT_PRESET` | Style for new videos |
| `face_aware` | `POPCAPS_FACE_AWARE` | Keep captions off faces (`1` or `0`) |
| `openrouter_api_key`, `llm_model` | `OPENROUTER_API_KEY`, `POPCAPS_LLM_MODEL` | Optional: AI highlights and emoji |

Projects, fonts and models live in `POPCAPS_HOME` (default `~/.popcaps`).

## FAQ

**Is popcaps free?**
Yes. It is free and open source under the MIT licence, with no watermark, credits or limits. Transcription runs on your own computer. The only optional cost is your own AI model for AI highlights, which is a fraction of a cent per video.

**Is it a Submagic alternative?**
Yes. popcaps makes the same kind of animated, word-by-word captions, with styles, highlights, emoji and safe-zone guides, but it runs on your computer for free and lets you export a transparent caption layer and subtitle files as well.

**Does my video get uploaded anywhere?**
No. The video, audio and transcription stay on your computer. If you turn on AI highlights, only the caption text is sent to the model you chose.

**Which languages are supported?**
Whisper transcribes 90+ languages. Captions follow whatever is spoken. Styles with capital letters work best in languages with a Latin, Greek or Cyrillic script.

**Can I use my own font?**
Yes. Upload a .ttf or .otf under Style, then Customize. It keeps every outline, shadow and animation.

**Does it work on a Mac?**
Yes: Apple Silicon with macOS 14 or newer, and Intel with macOS 13 or newer. Install `ffmpeg-full` from Homebrew rather than `ffmpeg`; see [macOS](#macos).

**Do I need a GPU?**
No. A modern CPU transcribes a minute of speech in roughly 30 seconds to two minutes with the default model, depending on the processor. With an NVIDIA GPU (`uv sync --extra gpu`) it takes a few seconds.

**Can I use the captions in Premiere, DaVinci Resolve or CapCut?**
Yes. Export "Captions only, transparent" (ProRes 4444 .mov) or the small WebM, and put it on a track above your video. Or import the SRT, VTT or ASS file.

## Privacy and security

- Your videos, transcripts and settings stay in `POPCAPS_HOME` on your computer.
- With AI highlights turned on, the caption text goes to OpenRouter and the model you picked.
- The web app has no login and listens on localhost by default. Do not expose it to the internet without authentication in front of it.

## Development

```bash
uv sync
uv run pytest -q                  # backend and engine tests (need ffmpeg)
uv run ruff check src tests
npm --prefix frontend test        # web app tests
npm --prefix frontend run dev     # web app on :5173, proxies /api to :8000
uv run popcaps serve              # API and worker on :8000
```

## Contributing

Contributions are welcome through pull requests. Fork the repository, make your change on a branch, and open a pull request against `main`; a maintainer reviews and merges it. The easiest place to start is [adding a caption style](CONTRIBUTING.md#add-a-caption-style). Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Bugs and ideas go in [issues](https://github.com/T3-Venture-Labs-Limited/popcaps/issues).

You are also free to fork popcaps and make it your own under the MIT licence.

If popcaps saves you a subscription, a star helps other people find it.

## Credits

- Speech recognition by [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and OpenAI's Whisper models. Face detection by [MediaPipe](https://github.com/google-ai-edge/mediapipe).
- Captions are rendered by [libass](https://github.com/libass/libass), in the browser through [JASSUB](https://github.com/ThaUnknown/jassub), and exported with [ffmpeg](https://ffmpeg.org).
- Emoji images from [Noto Emoji](https://github.com/googlefonts/noto-emoji) (SIL Open Font License).
- Caption fonts: Montserrat, Anton, Archivo Black, Bangers, Bebas Neue, Lilita One and Poppins (SIL Open Font License) and Permanent Marker (Apache License 2.0). Licences are in `src/popcaps/engine/fonts/licenses`.
- The web app is set in [Dela Gothic One](https://github.com/syakuzen/DelaGothic) and [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/) by the Braille Institute (SIL Open Font License).
- Demo footage from [Pexels](https://www.pexels.com), narrated with [shortstock](https://github.com/T3-Venture-Labs-Limited/short-stock).

## License

[MIT](LICENSE)
