"""The popcaps caption engine.

Everything needed to turn word timings into animated captions, with no dependency on the web
app: transcription, re-timing edited text, layout, presets, the ASS compiler, emoji overlays
and every export format. The app, CLI and other tools build on this package.

A transcript is a list of words, each a dict::

    {"text": "Hello", "start": 0.12, "end": 0.48,
     "emph": None,      # True / False forces emphasis on or off, None lets the preset decide
     "emoji": None,     # an emoji shown above the caption from this word on
     "br": False}       # True starts a new caption after this word
"""
