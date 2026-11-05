"""HTTP API and web app."""

from __future__ import annotations

import json
import os
import shutil
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from popcaps import __version__, db, projects
from popcaps.config import PACKAGE_DIR, SETTINGS, emoji_cache_dir, get_setting, home, mask, user_fonts_dir
from popcaps.doctor import checks
from popcaps.engine import emoji, export, fonts, presets
from popcaps.engine.presets import Preset
from popcaps.engine.words import clean
from popcaps.worker import Worker

WEB_DIR = PACKAGE_DIR / "web"


class LinkBody(BaseModel):
    url: str = Field(..., min_length=8, max_length=2000)


class ProjectPatch(BaseModel):
    title: str | None = Field(None, max_length=200)
    words: list[dict[str, Any]] | None = None
    preset_id: str | None = None
    style: dict[str, Any] | None = None
    layout: dict[str, Any] | None = None


class CompileBody(BaseModel):
    words: list[dict[str, Any]] | None = None
    preset_id: str | None = None
    style: dict[str, Any] | None = None
    layout: dict[str, Any] | None = None


class EditBody(BaseModel):
    start: int = Field(..., ge=0)
    end: int = Field(..., ge=0)
    text: str = Field("", max_length=5000)


class SpanBody(BaseModel):
    start: int = Field(..., ge=0)
    end: int = Field(..., ge=1)


class TranscribeBody(BaseModel):
    model: Literal["small", "medium", "turbo", "large"] | None = None
    language: str | None = Field(None, max_length=12)
    vocabulary: list[str] | None = None


class ExportBody(BaseModel):
    formats: list[str] = Field(default_factory=lambda: ["mp4"], min_length=1)
    quality: Literal["high", "balanced", "small"] = "high"


class StyleBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    preset_id: str
    style: dict[str, Any] = Field(default_factory=dict)


class SettingsBody(BaseModel):
    values: dict[str, str | None]


def create_app(start_worker: bool = True) -> FastAPI:
    worker = Worker() if start_worker else None

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        if worker:
            worker.start()
        yield
        if worker:
            worker.stop()

    app = FastAPI(title="popcaps", version=__version__, lifespan=lifespan)

    @app.middleware("http")
    async def isolate(request: Request, call_next):
        # The caption preview runs libass in a multi-threaded WebAssembly worker, which
        # needs a cross-origin isolated page.
        response = await call_next(request)
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["Cross-Origin-Embedder-Policy"] = "require-corp"
        response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        return response

    def wake() -> None:
        if worker:
            worker.wake()

    def project_or_404(project_id: str) -> dict:
        project = db.get_project(project_id)
        if project is None:
            raise HTTPException(404, "No such project")
        return project

    # ── health and settings ──────────────────────────────────────────────────

    @app.get("/api/health")
    def health() -> dict:
        return {
            "version": __version__,
            "checks": checks(),
            "queue": db.queue_counts(),
            "worker": bool(worker),
        }

    @app.get("/api/settings")
    def get_settings() -> list[dict]:
        out = []
        for key, spec in SETTINGS.items():
            stored, value = db.get_setting(key), get_setting(key)
            source = "app" if stored else "env" if os.environ.get(spec.env) else "default"
            out.append(
                {
                    "key": key,
                    "value": mask(value) if spec.secret else value,
                    "is_set": bool(value),
                    "secret": spec.secret,
                    "source": source,
                    "env": spec.env,
                    "description": spec.description,
                }
            )
        return out

    @app.put("/api/settings")
    def put_settings(body: SettingsBody) -> list[dict]:
        for key, value in body.values.items():
            if key not in SETTINGS:
                raise HTTPException(400, f"Unknown setting: {key}")
            if SETTINGS[key].secret and value and "••••" in value:
                continue  # the masked value sent back unchanged
            db.set_setting(key, value.strip() if value else None)
        return get_settings()

    @app.get("/api/models")
    def models() -> list[dict]:
        from popcaps.llm import list_models

        try:
            return list_models()
        except Exception as exc:
            raise HTTPException(502, f"Could not load models: {exc}") from exc

    # ── styles, fonts and emoji ──────────────────────────────────────────────

    @app.get("/api/presets")
    def list_presets() -> list[dict]:
        builtin = [{**p.to_dict(), "builtin": True} for p in presets.builtin()]
        saved = [
            {**Preset.from_dict(s["data"]).to_dict(), "id": s["id"], "name": s["name"], "builtin": False}
            for s in db.list_styles()
        ]
        return saved + builtin

    @app.post("/api/presets")
    def save_preset(body: StyleBody) -> dict:
        base = projects.style_preset(body.preset_id)
        if base is None:
            raise HTTPException(404, "No such style")
        data = base.merged(body.style).to_dict()
        data.pop("id", None)
        data["description"] = f"Your style, based on {base.name}."
        saved = db.save_style(body.name.strip(), data)
        return {
            **Preset.from_dict(data).to_dict(),
            "id": saved["id"],
            "name": saved["name"],
            "builtin": False,
        }

    @app.delete("/api/presets/{style_id}")
    def delete_preset(style_id: str) -> dict:
        if not style_id.startswith("my-"):
            raise HTTPException(400, "Built-in styles can't be deleted")
        db.delete_style(style_id)
        return {"deleted": style_id}

    @app.get("/api/fonts")
    def list_fonts() -> list[dict]:
        return [
            {"name": f.name, "family": f.family, "bundled": f.bundled, "url": f"/api/fonts/{f.path.name}"}
            for f in fonts.available(projects.font_dirs())
        ]

    @app.get("/api/fonts/{file_name}")
    def font_file(file_name: str) -> FileResponse:
        match = next((p for p in fonts.font_files(projects.font_dirs()) if p.name == file_name), None)
        if match is None:
            raise HTTPException(404, "No such font")
        return FileResponse(match, media_type="font/ttf", headers={"Cache-Control": "max-age=86400"})

    @app.post("/api/fonts")
    async def upload_font(file: UploadFile) -> dict:
        name = Path(file.filename or "font.ttf").name
        if Path(name).suffix.lower() not in fonts.FONT_SUFFIXES:
            raise HTTPException(400, "Upload a .ttf or .otf font file")
        target = user_fonts_dir() / name
        with target.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        try:
            info = fonts.font_info(target)
        except Exception as exc:
            target.unlink(missing_ok=True)
            raise HTTPException(400, "That file isn't a font popcaps can read") from exc
        return {
            "name": info.name,
            "family": info.family,
            "bundled": False,
            "url": f"/api/fonts/{target.name}",
        }

    @app.get("/api/emoji")
    def common_emoji() -> list[str]:
        return list(emoji.COMMON)

    @app.get("/api/emoji/{name}.png")
    def emoji_image(name: str) -> FileResponse:
        try:
            symbol = "".join(chr(int(part, 16)) for part in name.removeprefix("emoji_u").split("_"))
        except ValueError as exc:
            raise HTTPException(404, "No such emoji") from exc
        path = emoji.image_path(symbol, emoji_cache_dir())
        if path is None:
            raise HTTPException(404, "No image for that emoji")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "max-age=604800"})

    # ── projects ─────────────────────────────────────────────────────────────

    @app.get("/api/projects")
    def list_projects() -> list[dict]:
        return db.list_projects()

    @app.post("/api/projects")
    async def upload_project(file: UploadFile) -> dict:
        name = Path(file.filename or "video.mp4").name
        if Path(name).suffix.lower() not in projects.VIDEO_SUFFIXES:
            raise HTTPException(400, f"That doesn't look like a video ({', '.join(projects.VIDEO_SUFFIXES)})")
        incoming = home() / "incoming"
        incoming.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=incoming, suffix=Path(name).suffix, delete=False) as tmp:
            shutil.copyfileobj(file.file, tmp)
        project = projects.create_from_file(Path(tmp.name), name, move=True)
        wake()
        return project

    @app.post("/api/projects/link")
    def link_project(body: LinkBody) -> dict:
        try:
            project = projects.create_from_url(body.url)
        except projects.ProjectError as exc:
            raise HTTPException(400, str(exc)) from exc
        wake()
        return project

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str) -> dict:
        project = project_or_404(project_id)
        project["jobs"] = db.list_jobs(project_id)
        return project

    @app.patch("/api/projects/{project_id}")
    def patch_project(project_id: str, body: ProjectPatch) -> dict:
        project_or_404(project_id)
        fields = body.model_dump(exclude_none=True)
        if "words" in fields:
            fields["words"] = clean(fields["words"])
        if "preset_id" in fields and projects.style_preset(fields["preset_id"]) is None:
            raise HTTPException(404, "No such style")
        if "style" in fields:
            fields["style"] = {k: v for k, v in fields["style"].items() if k in Preset.__dataclass_fields__}
        db.update_project(project_id, **fields)
        return get_project(project_id)

    @app.delete("/api/projects/{project_id}")
    def delete_project(project_id: str) -> dict:
        project_or_404(project_id)
        projects.delete(project_id)
        return {"deleted": project_id}

    @app.get("/api/projects/{project_id}/preview")
    def preview(project_id: str) -> FileResponse:
        path = projects.preview_path(project_id)
        if not path.exists():
            raise HTTPException(404, "The preview isn't ready yet")
        return FileResponse(path, media_type="video/mp4")

    @app.get("/api/projects/{project_id}/peaks")
    def peaks(project_id: str) -> list[float]:
        path = projects.peaks_path(project_id)
        return json.loads(path.read_text()) if path.exists() else []

    @app.get("/api/projects/{project_id}/poster")
    def poster(project_id: str) -> FileResponse:
        path = projects.folder(project_id) / "poster.jpg"
        source = projects.preview_path(project_id)
        if not path.exists() and source.exists():
            from popcaps.engine.media import run_ffmpeg

            run_ffmpeg(
                [
                    "-ss",
                    "1",
                    "-i",
                    str(source),
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=480:-2",
                    "-q:v",
                    "4",
                    str(path),
                ]
            )
        if not path.exists():
            raise HTTPException(404, "No poster yet")
        return FileResponse(path, media_type="image/jpeg")

    @app.post("/api/projects/{project_id}/compile")
    def compile_preview(project_id: str, body: CompileBody) -> dict:
        """The captions as ASS for the live preview, from unsaved edits; the export uses the same compiler."""
        project = project_or_404(project_id)
        try:
            compiled, preset, info = projects.compile_project(
                project, words=body.words, preset_id=body.preset_id, style=body.style, layout=body.layout
            )
        except projects.ProjectError as exc:
            raise HTTPException(409, str(exc)) from exc
        return {
            "ass": compiled.ass,
            "emoji": [{**e, "url": f"/api/emoji/{emoji.file_name(e['emoji'])}.png"} for e in compiled.emoji],
            "cards": [
                {
                    "start": c.start,
                    "end": c.end,
                    "indices": c.indices,
                    "emphasis": sorted(c.indices[i] for i in c.emphasis),
                }
                for c in compiled.cards
            ],
            "preset": preset.to_dict(),
            **info,
        }

    @app.post("/api/projects/{project_id}/edit")
    def edit_words(project_id: str, body: EditBody) -> dict:
        """Replace words[start:end] with new text, keeping the timing. Returns the new words (not saved)."""
        project = project_or_404(project_id)
        words = project["words"]
        if body.start > body.end or body.end > len(words):
            raise HTTPException(400, "Those words are not in the transcript")
        return {"words": projects.edit_text(words, body.start, body.end, body.text)}

    @app.post("/api/projects/{project_id}/resync")
    def resync(project_id: str, body: SpanBody) -> dict:
        project_or_404(project_id)
        try:
            return {"words": projects.resync(project_id, body.start, body.end)}
        except projects.ProjectError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post("/api/projects/{project_id}/ai")
    def ai_style(project_id: str, emoji_too: bool = True) -> dict:
        project_or_404(project_id)
        from popcaps.llm import LLMError

        try:
            return {"words": projects.ai_style(project_id, emoji=emoji_too)}
        except LLMError as exc:
            raise HTTPException(502, str(exc)) from exc
        except projects.ProjectError as exc:
            raise HTTPException(409, str(exc)) from exc

    @app.post("/api/projects/{project_id}/transcribe")
    def retranscribe(project_id: str, body: TranscribeBody) -> dict:
        project = project_or_404(project_id)
        if project["status"] == "preparing":
            raise HTTPException(409, "This video is still being prepared")
        if body.vocabulary is not None or body.language is not None:
            layout = {**(project.get("layout") or {})}
            if body.vocabulary is not None:
                layout["vocabulary"] = [v.strip() for v in body.vocabulary if v.strip()]
            if body.language is not None:
                layout["language"] = body.language
            db.update_project(project_id, layout=layout)
        job = db.create_job(project_id, "transcribe", body.model_dump(exclude_none=True))
        db.update_project(
            project_id, status="preparing", stage="Waiting to transcribe", progress=0, error=None
        )
        wake()
        return job

    @app.post("/api/projects/{project_id}/retry")
    def retry(project_id: str) -> dict:
        project = project_or_404(project_id)
        if project["status"] != "failed":
            raise HTTPException(409, "Only failed projects can be retried")
        last = next(iter(db.list_jobs(project_id, "prepare")), None)
        job = db.create_job(project_id, "prepare", (last or {}).get("options") or {})
        db.update_project(project_id, status="preparing", stage="queued", progress=0, error=None)
        wake()
        return job

    # ── exports ──────────────────────────────────────────────────────────────

    @app.get("/api/formats")
    def formats() -> dict:
        return export.FORMATS

    @app.post("/api/projects/{project_id}/exports")
    def create_export(project_id: str, body: ExportBody) -> dict:
        project = project_or_404(project_id)
        if project["status"] != "ready":
            raise HTTPException(409, "The video isn't ready yet")
        unknown = [f for f in body.formats if f not in export.FORMATS]
        if unknown:
            raise HTTPException(400, f"Unknown format: {', '.join(unknown)}")
        job = db.create_job(project_id, "export", body.model_dump())
        wake()
        return job

    @app.get("/api/jobs/{job_id}")
    def get_job(job_id: str) -> dict:
        job = db.get_job(job_id)
        if job is None:
            raise HTTPException(404, "No such job")
        return job

    @app.get("/api/jobs/{job_id}/files/{name}")
    def export_file(job_id: str, name: str) -> FileResponse:
        job = db.get_job(job_id)
        if job is None or not any(o["name"] == name for o in job["outputs"] or []):
            raise HTTPException(404, "No such file")
        path = projects.exports_dir(job["project_id"]) / job_id / name
        if not path.exists():
            raise HTTPException(404, "The file was removed")
        return FileResponse(path, filename=name)

    # ── web app ──────────────────────────────────────────────────────────────

    if (WEB_DIR / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str) -> FileResponse:
            if path.startswith("api/"):
                raise HTTPException(404)
            candidate = (WEB_DIR / path).resolve()
            if path and candidate.is_file() and WEB_DIR.resolve() in candidate.parents:
                return FileResponse(candidate)
            # Always revalidate the page, so an upgrade never runs yesterday's scripts.
            return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-cache"})

    @app.exception_handler(projects.ProjectError)
    async def project_error(_: Request, exc: projects.ProjectError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=400)

    return app
