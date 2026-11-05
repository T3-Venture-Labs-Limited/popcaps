"""Paths and settings.

Settings are stored in the local SQLite database so they can be edited from the web app or
the CLI. Environment variables act as fallbacks, which is handy for Docker.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent


def home() -> Path:
    """Root folder for the database, projects, fonts and models (``POPCAPS_HOME``)."""
    path = Path(os.environ.get("POPCAPS_HOME", Path.home() / ".popcaps")).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    return path


def projects_dir() -> Path:
    return home() / "projects"


def user_fonts_dir() -> Path:
    path = home() / "fonts"
    path.mkdir(parents=True, exist_ok=True)
    return path


def models_dir() -> Path:
    return home() / "models"


def emoji_cache_dir() -> Path:
    return home() / "emoji"


@dataclass(frozen=True, slots=True)
class SettingSpec:
    env: str
    default: str = ""
    secret: bool = False
    description: str = ""


SETTINGS: dict[str, SettingSpec] = {
    "whisper_model": SettingSpec(
        "POPCAPS_WHISPER_MODEL", "turbo", description="small, medium, turbo or large (accuracy vs speed)"
    ),
    "language": SettingSpec("POPCAPS_LANGUAGE", "", description="Spoken language code, empty to detect"),
    "vocabulary": SettingSpec(
        "POPCAPS_VOCABULARY", description="Names and words to spell right, separated by commas"
    ),
    "device": SettingSpec("POPCAPS_DEVICE", "auto", description="auto, cuda or cpu"),
    "default_preset": SettingSpec("POPCAPS_DEFAULT_PRESET", "punch", description="Style for new projects"),
    "face_aware": SettingSpec("POPCAPS_FACE_AWARE", "1", description="Keep captions off faces (1 or 0)"),
    "llm_provider": SettingSpec("POPCAPS_LLM_PROVIDER", "openrouter", description="LLM provider"),
    "openrouter_api_key": SettingSpec(
        "OPENROUTER_API_KEY", secret=True, description="Optional. AI picks emphasis words and emoji"
    ),
    "llm_model": SettingSpec(
        "POPCAPS_LLM_MODEL", "google/gemini-3.8-flash", description="Model for emphasis and emoji"
    ),
}


def get_setting(key: str) -> str:
    """Database value, then environment variable, then default."""
    from popcaps import db

    spec = SETTINGS[key]
    value = db.get_setting(key)
    if value:
        return value
    return os.environ.get(spec.env, spec.default)


def vocabulary() -> list[str]:
    return [v.strip() for v in get_setting("vocabulary").split(",") if v.strip()]


def mask(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "••••"
    return f"{value[:3]}••••{value[-4:]}"
