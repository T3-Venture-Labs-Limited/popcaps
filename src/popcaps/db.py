"""SQLite storage for projects, jobs, saved styles and settings."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,            -- preparing | ready | failed
    stage TEXT,                      -- what preparing is doing now
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    source TEXT NOT NULL,            -- original file name or link
    width INTEGER,
    height INTEGER,
    duration REAL,
    fps REAL,
    has_audio INTEGER,
    language TEXT,
    model TEXT,
    words TEXT NOT NULL DEFAULT '[]',
    preset_id TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT '{}', -- overrides on top of the preset
    layout TEXT NOT NULL DEFAULT '{}',-- position, emphasis mode, vocabulary
    faces TEXT,
    claimed_by INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,              -- prepare | transcribe | export
    status TEXT NOT NULL,            -- queued | running | done | failed
    progress REAL NOT NULL DEFAULT 0,
    stage TEXT,
    error TEXT,
    options TEXT NOT NULL DEFAULT '{}',
    outputs TEXT NOT NULL DEFAULT '[]',
    claimed_by INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS styles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

JSON_FIELDS = {"words", "style", "layout", "faces", "options", "outputs", "data"}


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


_initialized: set[str] = set()
_init_lock = threading.Lock()


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    from popcaps.config import home

    path = str(home() / "popcaps.db")
    with _init_lock:  # create the schema once per process, and again if the file was deleted
        if path not in _initialized or not os.path.exists(path):
            init = sqlite3.connect(path, timeout=30)
            try:
                init.execute("PRAGMA journal_mode = WAL")
                init.executescript(SCHEMA)
            finally:
                init.close()
            _initialized.add(path)
    conn = sqlite3.connect(path, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def _row(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    data = dict(row)
    for key in JSON_FIELDS & data.keys():
        data[key] = json.loads(data[key]) if data[key] else None
    if "has_audio" in data and data["has_audio"] is not None:
        data["has_audio"] = bool(data["has_audio"])
    return data


def _update(table: str, row_id: str, fields: dict[str, Any]) -> None:
    if not fields:
        return
    values = [json.dumps(v) if k in JSON_FIELDS else v for k, v in fields.items()]
    assignments = ", ".join(f"{k} = ?" for k in fields)
    with connect() as conn:
        conn.execute(f"UPDATE {table} SET {assignments} WHERE id = ?", [*values, row_id])


def _insert(table: str, row: dict[str, Any]) -> None:
    values = [json.dumps(v) if k in JSON_FIELDS else v for k, v in row.items()]
    with connect() as conn:
        conn.execute(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", values)


# ── projects ─────────────────────────────────────────────────────────────────


def create_project(title: str, source: str, preset_id: str, layout: dict | None = None) -> dict[str, Any]:
    ts = now()
    row = {
        "id": new_id(),
        "title": title,
        "status": "preparing",
        "stage": "queued",
        "source": source,
        "preset_id": preset_id,
        "layout": layout or {},
        "style": {},
        "words": [],
        "created_at": ts,
        "updated_at": ts,
    }
    _insert("projects", row)
    return get_project(row["id"])  # type: ignore[return-value]


def get_project(project_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        return _row(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())


def list_projects(limit: int = 500) -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, title, status, stage, progress, error, source, width, height, duration, preset_id, "
            "created_at, updated_at FROM projects ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [_row(r) for r in rows]  # type: ignore[misc]


def update_project(project_id: str, **fields: Any) -> None:
    _update("projects", project_id, {**fields, "updated_at": now()})


def delete_project(project_id: str) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))


# ── jobs ─────────────────────────────────────────────────────────────────────


def create_job(
    project_id: str, kind: str, options: dict | None = None, run_here: bool = False
) -> dict[str, Any]:
    """Queue a job, or with ``run_here`` claim it for this process (the CLI runs it in the foreground)."""
    ts = now()
    row = {
        "id": new_id(),
        "project_id": project_id,
        "kind": kind,
        "status": "running" if run_here else "queued",
        "stage": "queued",
        "options": options or {},
        "outputs": [],
        "claimed_by": os.getpid() if run_here else None,
        "created_at": ts,
        "updated_at": ts,
    }
    _insert("jobs", row)
    return get_job(row["id"])  # type: ignore[return-value]


def get_job(job_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        return _row(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())


def list_jobs(project_id: str, kind: str | None = None) -> list[dict[str, Any]]:
    query, args = "SELECT * FROM jobs WHERE project_id = ?", [project_id]
    if kind:
        query += " AND kind = ?"
        args.append(kind)
    with connect() as conn:
        return [_row(r) for r in conn.execute(query + " ORDER BY created_at DESC", args).fetchall()]  # type: ignore[misc]


def update_job(job_id: str, **fields: Any) -> None:
    _update("jobs", job_id, {**fields, "updated_at": now()})


def claim_next_job() -> dict[str, Any] | None:
    """Atomically move the oldest queued job to ``running``."""
    with connect() as conn:
        row = conn.execute(
            "UPDATE jobs SET status = 'running', error = NULL, claimed_by = ?, updated_at = ? WHERE id = ("
            "SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1) RETURNING *",
            (os.getpid(), now()),
        ).fetchone()
    return _row(row)


def queue_counts() -> dict[str, int]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT status, COUNT(*) AS n FROM jobs WHERE status IN ('queued', 'running') GROUP BY status"
        ).fetchall()
    counts = {"queued": 0, "running": 0}
    counts.update({r["status"]: r["n"] for r in rows})
    return counts


def requeue_interrupted_jobs() -> None:
    """Jobs left ``running`` by a process that no longer exists go back to the queue."""
    with connect() as conn:
        for row in conn.execute("SELECT id, claimed_by FROM jobs WHERE status = 'running'").fetchall():
            if row["claimed_by"] and _alive(row["claimed_by"]):
                continue
            conn.execute("UPDATE jobs SET status = 'queued', claimed_by = NULL WHERE id = ?", (row["id"],))


def _alive(pid: int) -> bool:
    if pid == os.getpid():
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


# ── saved styles ─────────────────────────────────────────────────────────────


def list_styles() -> list[dict[str, Any]]:
    with connect() as conn:
        return [_row(r) for r in conn.execute("SELECT * FROM styles ORDER BY created_at").fetchall()]  # type: ignore[misc]


def save_style(name: str, data: dict) -> dict[str, Any]:
    row = {"id": "my-" + new_id()[:8], "name": name, "data": data, "created_at": now()}
    _insert("styles", row)
    return row


def get_style(style_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        return _row(conn.execute("SELECT * FROM styles WHERE id = ?", (style_id,)).fetchone())


def delete_style(style_id: str) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM styles WHERE id = ?", (style_id,))


# ── settings ─────────────────────────────────────────────────────────────────


def get_setting(key: str) -> str | None:
    with connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_setting(key: str, value: str | None) -> None:
    with connect() as conn:
        if value:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )
        else:
            conn.execute("DELETE FROM settings WHERE key = ?", (key,))
