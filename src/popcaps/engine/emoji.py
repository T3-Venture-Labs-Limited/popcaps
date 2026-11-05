"""Colour emoji as images (libass cannot draw colour emoji).

Images come from Google's Noto Emoji (SIL Open Font License). A set of common emoji is
bundled; anything else is downloaded once and cached.
"""

from __future__ import annotations

import urllib.request
from pathlib import Path

BUNDLED_DIR = Path(__file__).resolve().parent / "emoji"
SOURCE = "https://raw.githubusercontent.com/googlefonts/noto-emoji/main/2D/png/512/{name}.png"

# Offered in the editor's emoji picker and to the AI; all are bundled.
COMMON = (
    "🔥 💯 🚀 💡 ✅ ❌ ⚠️ 👉 👀 😂 🤯 😱 😍 🥲 🙏 👏 💪 🧠 ❤️ 💔 ✨ ⭐ 🎯 🏆 💰 💸 📈 📉 ⏰ ⏳ 📱 💻 🎉 🤝 "
    "👍 👎 🤔 😅 😎 🙌 ⚡ 🌍 🍕 ☕ 🎬 📸 🎤 🎵 🛒 🎁 🔑 🔒 📌 📣 💬 🗣️ 👇 ☝️ 🤫 🫡 😤 🥳 😴 🏃 🧘 💤 🍎 💊 "
    "🏠 ✈️ 🚗 📚 ✍️ 🧪 🔍 🛠️ ⚙️ 🤖 👑 💎 🌱 🌊 ☀️ 🌙 ❓ ❗ 🆕 🆓 🔔 🧩 🪄 🫶"
).split()


def file_name(emoji: str) -> str:
    """Noto's file name: lower-case code points joined by underscores, without variation selectors."""
    points = [f"{ord(ch):x}" for ch in emoji if ord(ch) not in (0xFE0F, 0xFE0E)]
    return "emoji_u" + "_".join(points)


def image_path(emoji: str, cache_dir: Path, download: bool = True) -> Path | None:
    name = file_name(emoji)
    for folder in (BUNDLED_DIR, cache_dir):
        path = folder / f"{name}.png"
        if path.exists():
            return path
    if not download:
        return None
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / f"{name}.png"
    try:
        with urllib.request.urlopen(SOURCE.format(name=name), timeout=15) as response:  # noqa: S310
            data = response.read()
    except Exception:
        return None
    if not data.startswith(b"\x89PNG"):
        return None
    target.write_bytes(data)
    return target
