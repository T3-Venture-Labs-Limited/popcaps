# popcaps codebase map

popcaps captions videos: local transcription with word timings, animated captions in a web editor, and exports. Python 3.11+ (FastAPI, SQLite) with a React + Vite web app.

## Layout

- `src/popcaps/engine/`: the caption engine. No imports from the app, so it can be used on its own.
  - `words.py`: the word model and `retime`, which applies text edits while keeping timings.
  - `transcribe.py`: faster-whisper with hotwords (vocabulary), GPU detection and CPU fallback, and `resync` for one line.
  - `layout.py`: groups words into captions ("cards"), automatic emphasis and fitting captions inside the frame.
  - `presets.py` and `presets/*.json`: the caption style format and the built-in styles.
  - `ass.py`: compiles cards into ASS subtitles with animation, and plans emoji overlays.
  - `export.py`: MP4 with captions, transparent ProRes 4444 / VP9 overlays, SRT, VTT and ASS.
  - `emoji.py`, `fonts.py`, `faces.py`, `media.py`, `ai.py`: emoji images, font lookup and measurement, face-aware placement, ffmpeg helpers, AI emphasis.
- `src/popcaps/projects.py`: projects (prepare, compile, edit, re-sync, AI styling, export) shared by the API, CLI and worker.
- `src/popcaps/api.py`, `cli.py`, `worker.py`, `db.py`, `config.py`, `doctor.py`, `llm.py`: the app around the engine.
- `frontend/src/`: the editor. `components/Stage.tsx` previews captions with JASSUB (libass compiled to WebAssembly) from the same ASS the export burns in.

## Rules that keep it working

- **One compiler, one renderer.** The preview and every export use `engine.ass.compile_captions` and libass. Never draw captions in the browser any other way.
- Every word in an ASS line sets all of its own override tags; tags otherwise carry over to the next word.
- Phones store rotation in the file: always use `media.probe` for the displayed size.
- Never call `ffmpeg`/`ffprobe` by name: use `media.ffmpeg_bin()` / `ffprobe_bin()`. On macOS the ffmpeg that can draw captions is Homebrew's `ffmpeg-full`, which is off the PATH when the standard `ffmpeg` is also installed.
- The web app needs cross-origin isolation (COOP/COEP headers) for JASSUB's threaded worker.
- libass cannot draw colour emoji, so emoji are image overlays planned in `ass.plan_emoji`.

## Checks

```bash
uv run ruff check src tests && uv run ruff format --check src tests && uv run pytest -q
npm --prefix frontend test && npm --prefix frontend run build
```
