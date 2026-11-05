"""Command line interface. Every command that returns data supports --json, for scripts and AI agents."""

from __future__ import annotations

import argparse
import json
import logging
import shutil
import sys
from pathlib import Path
from typing import Any

from popcaps import __version__


def _print(data: Any, as_json: bool, text: str | None = None) -> None:
    if as_json:
        print(json.dumps(data, indent=2, ensure_ascii=False, default=str))
    elif text is not None:
        print(text)


def _fail(message: str, as_json: bool, code: int = 1) -> int:
    if as_json:
        print(json.dumps({"error": message}))
    else:
        print(f"error: {message}", file=sys.stderr)
    return code


def _progress(enabled: bool):
    last = {"text": ""}

    def report(stage: str, fraction: float) -> None:
        if not enabled:
            return
        text = f"\r{stage}… {round(fraction * 100):3d}%"
        if text != last["text"]:
            print(text.ljust(48), end="", file=sys.stderr, flush=True)
            last["text"] = text

    return report


# ── commands ─────────────────────────────────────────────────────────────────


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    from popcaps.api import create_app

    print(f"popcaps {__version__} running at http://{args.host}:{args.port}", flush=True)
    uvicorn.run(create_app(), host=args.host, port=args.port, log_level="warning")
    return 0


def cmd_caption(args: argparse.Namespace) -> int:
    """Caption a video in the foreground: prepare, style and export in one go."""
    from popcaps import db, projects
    from popcaps.engine import export

    report = _progress(not args.json)
    formats = [f.strip() for f in args.format.split(",") if f.strip()]
    unknown = [f for f in formats if f not in export.FORMATS]
    if unknown:
        return _fail(
            f"unknown format {', '.join(unknown)}; choose from {', '.join(export.FORMATS)}", args.json
        )
    if args.preset and projects.style_preset(args.preset) is None:
        return _fail(f"unknown style '{args.preset}'; see `popcaps presets`", args.json)

    try:
        if "://" in args.video:
            project = projects.create_from_url(args.video, run_here=True)
        else:
            path = Path(args.video).expanduser()
            if not path.exists():
                return _fail(f"{path} does not exist", args.json)
            project = projects.create_from_file(path, path.name, run_here=True)
    except projects.ProjectError as exc:
        return _fail(str(exc), args.json)
    project_id = project["id"]
    layout = dict(project.get("layout") or {})
    if args.vocab:
        layout["vocabulary"] = [v.strip() for v in args.vocab.split(",") if v.strip()]
    if args.language:
        layout["language"] = args.language
    if args.position is not None:
        layout["position"] = args.position
    layout["emphasis"] = "off" if args.emphasis == "off" else "auto"
    db.update_project(
        project_id,
        layout=layout,
        preset_id=args.preset or project["preset_id"],
        **({"title": args.title} if args.title else {}),
    )

    job = db.get_job(project["job_id"])
    _watch(job, lambda j: projects.run_job(j), report)  # type: ignore[arg-type]
    project = db.get_project(project_id)
    if project["status"] != "ready":
        return _fail(project.get("error") or "preparing the video failed", args.json)

    if args.emphasis == "ai":
        try:
            projects.ai_style(project_id, emoji=not args.no_emoji)
        except Exception as exc:  # AI styling is optional; keep the automatic emphasis
            print(f"\nAI styling skipped: {exc}", file=sys.stderr)

    job = db.create_job(project_id, "export", {"formats": formats, "quality": args.quality}, run_here=True)
    _watch(job, lambda j: projects.run_job(j), report)
    job = db.get_job(job["id"])
    if not args.json:
        print(file=sys.stderr)
    if job["status"] != "done":
        return _fail(job.get("error") or "export failed", args.json)

    files = []
    out_dir = Path(args.out).expanduser() if args.out else None
    for output in job["outputs"]:
        path = projects.exports_dir(project_id) / job["id"] / output["name"]
        if out_dir:
            out_dir.mkdir(parents=True, exist_ok=True)
            path = Path(shutil.copy2(path, out_dir / output["name"]))
        files.append({"format": output["format"], "file": str(path), "size": output["size"]})
    project = db.get_project(project_id)
    result = {
        "project_id": project_id,
        "title": project["title"],
        "language": project["language"],
        "duration_seconds": project["duration"],
        "words": len(project["words"]),
        "style": project["preset_id"],
        "files": files,
    }
    _print(result, args.json, "\n".join(f["file"] for f in files))
    return 0


def _watch(job: dict, run, report) -> None:
    """Run a job here while echoing its progress."""
    import threading
    import time

    from popcaps import db

    done = threading.Event()

    def poll() -> None:
        while not done.is_set():
            current = db.get_job(job["id"])
            if current and current.get("stage") and current["stage"] != "queued":
                report(current["stage"], current.get("progress") or 0)
            time.sleep(0.5)

    thread = threading.Thread(target=poll, daemon=True)
    thread.start()
    try:
        run(job)
    finally:
        done.set()
        thread.join(timeout=1)


def cmd_presets(args: argparse.Namespace) -> int:
    from popcaps import db
    from popcaps.engine import presets

    rows = [{"id": p.id, "name": p.name, "description": p.description} for p in presets.builtin()]
    rows = [
        {"id": s["id"], "name": s["name"], "description": "Your saved style"} for s in db.list_styles()
    ] + rows
    _print(rows, args.json, "\n".join(f"{r['id']:<11} {r['description']}" for r in rows))
    return 0


def cmd_projects(args: argparse.Namespace) -> int:
    from popcaps import db

    rows = db.list_projects()
    lines = [f"{p['id']}  {p['status']:<9}  {p['preset_id']:<10}  {p['title']}" for p in rows]
    _print(rows, args.json, "\n".join(lines) or "No projects yet.")
    return 0


def cmd_show(args: argparse.Namespace) -> int:
    from popcaps import db

    project = db.get_project(args.project_id)
    if project is None:
        return _fail("no such project", args.json)
    project["jobs"] = db.list_jobs(args.project_id)
    if args.json:
        _print(project, True)
    else:
        print(f"{project['title']} ({project['status']}, {project['preset_id']})")
        print(" ".join(w["text"] for w in project["words"]))
    return 0


def cmd_export(args: argparse.Namespace) -> int:
    from popcaps import db, projects

    project = db.get_project(args.project_id)
    if project is None:
        return _fail("no such project", args.json)
    formats = [f.strip() for f in args.format.split(",") if f.strip()]
    job = db.create_job(
        args.project_id, "export", {"formats": formats, "quality": args.quality}, run_here=True
    )
    _watch(job, lambda j: projects.run_job(j), _progress(not args.json))
    job = db.get_job(job["id"])
    if job["status"] != "done":
        return _fail(job.get("error") or "export failed", args.json)
    files = [str(projects.exports_dir(args.project_id) / job["id"] / o["name"]) for o in job["outputs"]]
    if not args.json:
        print(file=sys.stderr)
    _print({"files": files}, args.json, "\n".join(files))
    return 0


def cmd_delete(args: argparse.Namespace) -> int:
    from popcaps import db, projects

    if db.get_project(args.project_id) is None:
        return _fail("no such project", args.json)
    projects.delete(args.project_id)
    _print({"deleted": args.project_id}, args.json, f"Deleted {args.project_id}")
    return 0


def cmd_config(args: argparse.Namespace) -> int:
    from popcaps import db
    from popcaps.config import SETTINGS, get_setting, mask

    if args.action == "set":
        if args.key not in SETTINGS:
            return _fail(f"unknown setting {args.key}; choose from {', '.join(SETTINGS)}", args.json)
        db.set_setting(args.key, args.value)
        _print({"key": args.key, "set": bool(args.value)}, args.json, f"Saved {args.key}")
        return 0
    rows = {k: (mask(get_setting(k)) if s.secret else get_setting(k)) for k, s in SETTINGS.items()}
    _print(rows, args.json, "\n".join(f"{k:<20} {v}" for k, v in rows.items()))
    return 0


def cmd_doctor(args: argparse.Namespace) -> int:
    from popcaps.doctor import checks

    results = checks()
    lines = [
        f"{'ok  ' if c['ok'] else ('FAIL' if c['required'] else '--  ')} {c['label']}: {c['detail']}"
        for c in results
    ]
    _print(results, args.json, "\n".join(lines))
    return 0 if all(c["ok"] for c in results if c["required"]) else 1


# ── parser ───────────────────────────────────────────────────────────────────


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="popcaps", description="Animated captions for your videos. Web app: `popcaps serve`."
    )
    parser.add_argument("--version", action="version", version=f"popcaps {__version__}")
    parser.add_argument("-v", "--verbose", action="store_true", help="show debug logs")
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")

    def command(name: str, help_text: str, func) -> argparse.ArgumentParser:
        p = sub.add_parser(name, help=help_text, description=help_text)
        p.add_argument("--json", action="store_true", help="print JSON")
        p.set_defaults(func=func)
        return p

    p = sub.add_parser("serve", help="start the web app and background worker")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.set_defaults(func=cmd_serve, json=False)

    p = command("caption", "caption a video file or link and export it", cmd_caption)
    p.add_argument("video", help="video file, or a link (YouTube, TikTok, …)")
    p.add_argument("--preset", "--style", dest="preset", help="caption style id (see `popcaps presets`)")
    p.add_argument("--format", default="mp4", help="comma-separated: mp4, mov, webm, srt, vtt, ass")
    p.add_argument("--out", help="copy the files into this folder")
    p.add_argument("--vocab", help="names and words to spell right, comma-separated")
    p.add_argument("--language", help="spoken language code, e.g. en (default: detect)")
    p.add_argument("--position", type=float, help="caption height, 0 (top) to 1 (bottom)")
    p.add_argument(
        "--emphasis",
        choices=["auto", "ai", "off"],
        default="auto",
        help="highlight key words automatically, with your AI model, or not at all",
    )
    p.add_argument("--no-emoji", action="store_true", help="with --emphasis ai: no emoji")
    p.add_argument("--quality", choices=["high", "balanced", "small"], default="high")
    p.add_argument("--title")

    command("presets", "list caption styles", cmd_presets)
    command("projects", "list projects", cmd_projects)
    p = command("show", "show a project and its transcript", cmd_show)
    p.add_argument("project_id")
    p = command("export", "export a project again (after editing it in the web app)", cmd_export)
    p.add_argument("project_id")
    p.add_argument("--format", default="mp4")
    p.add_argument("--quality", choices=["high", "balanced", "small"], default="high")
    p = command("delete", "delete a project and its files", cmd_delete)
    p.add_argument("project_id")
    p = command("config", "view or change settings", cmd_config)
    p.add_argument("action", choices=["get", "set"], nargs="?", default="get")
    p.add_argument("key", nargs="?")
    p.add_argument("value", nargs="?")
    command("doctor", "check ffmpeg, the caption renderer and optional features", cmd_doctor)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.WARNING, format="%(levelname)s %(name)s: %(message)s"
    )
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
