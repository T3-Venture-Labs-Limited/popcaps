"""AI suggestions for emphasis and emoji, with the user's own model.

The model only marks words: every suggestion lands in the transcript as an ordinary
``emph``/``emoji`` setting the user can see and change. Nothing is hidden or automatic.
"""

from __future__ import annotations

from typing import Any, Protocol

from popcaps.engine.emoji import COMMON
from popcaps.engine.layout import Card
from popcaps.engine.words import Word


class JsonModel(Protocol):
    def complete_json(self, system: str, user: str, schema: dict[str, Any], name: str) -> dict: ...


SYSTEM = """You style captions for short social videos (TikTok, Reels, Shorts).
You receive the captions, one per line, each word tagged with its number like `12:word`.

Choose:
1. emphasis: in captions that carry a key point, the ONE word worth highlighting: a number, a result, a strong
   verb or the punchline. Skip filler captions. Roughly every second or third caption, never two words in one
   caption, never articles, pronouns or prepositions.
2. emoji: a few emoji that add meaning, at most one for every four captions, on the word they illustrate.
   Prefer these: {emoji}. Never decorate every line.

Return word numbers exactly as given."""

SCHEMA = {
    "type": "object",
    "properties": {
        "emphasis": {"type": "array", "items": {"type": "integer"}},
        "emoji": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"word": {"type": "integer"}, "emoji": {"type": "string"}},
                "required": ["word", "emoji"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["emphasis", "emoji"],
    "additionalProperties": False,
}


def suggest(words: list[Word], cards: list[Card], model: JsonModel, emoji: bool = True) -> list[Word]:
    """Return a copy of ``words`` with AI emphasis (and emoji) applied over earlier automatic choices.

    Words the user set by hand (``emph`` True/False, or an emoji) are kept as they are.
    """
    lines = [" ".join(f"{i}:{words[i]['text']}" for i in card.indices) for card in cards]
    result = model.complete_json(
        SYSTEM.format(emoji=" ".join(COMMON[:40])), "\n".join(lines), SCHEMA, "caption_styling"
    )
    out = [dict(w) for w in words]
    card_of = {i: n for n, card in enumerate(cards) for i in card.indices}
    used_cards: set[int] = set()
    for index in result.get("emphasis", []):
        if isinstance(index, int) and 0 <= index < len(out) and out[index].get("emph") is None:
            card = card_of.get(index)
            if card in used_cards:
                continue
            used_cards.add(card)  # type: ignore[arg-type]
            out[index]["emph"] = True
    # Every other word the user hasn't set turns emphasis off, so the AI's choices replace the automatic ones.
    for word in out:
        if word.get("emph") is None:
            word["emph"] = False
    if emoji:
        budget = max(1, len(cards) // 4)
        for item in result.get("emoji", [])[:budget]:
            index, symbol = item.get("word"), str(item.get("emoji", "")).strip()
            if isinstance(index, int) and 0 <= index < len(out) and symbol and not out[index].get("emoji"):
                if len(symbol) <= 8:
                    out[index]["emoji"] = symbol
    return out
