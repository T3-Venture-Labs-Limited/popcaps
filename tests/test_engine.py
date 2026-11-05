import re
import subprocess
from pathlib import Path

import pytest

from popcaps.engine import ass, emoji, export, faces, fonts, layout, media, presets
from popcaps.engine.media import ffmpeg_bin, ffprobe_bin
from popcaps.engine.presets import Preset
from popcaps.engine.words import clean, fix_overlaps, make_word, retime, text_of


def sentence(text: str, start: float = 0.0, step: float = 0.3) -> list[dict]:
    return [make_word(t, start + i * step, start + i * step + step * 0.9) for i, t in enumerate(text.split())]


# ── words ────────────────────────────────────────────────────────────────────


def test_retime_keeps_unchanged_words_exactly():
    old = sentence("the quick brown fox jumps")
    old[1]["emph"] = True
    new = retime(old, "the quick brown fox leaps")
    assert [w["text"] for w in new] == ["the", "quick", "brown", "fox", "leaps"]
    assert new[0:4] == [{**w} for w in old[0:4]]  # times and settings untouched
    assert (new[4]["start"], new[4]["end"]) == (old[4]["start"], old[4]["end"])


def test_retime_splits_and_inserts_within_the_original_time():
    old = sentence("we gonna win")
    new = retime(old, "we going to win")
    assert [w["text"] for w in new] == ["we", "going", "to", "win"]
    assert new[1]["start"] == old[1]["start"] and new[2]["end"] == pytest.approx(old[1]["end"])
    assert new[1]["end"] <= new[2]["start"] + 1e-6

    inserted = retime(sentence("hello world"), "hello big world")
    assert [w["text"] for w in inserted] == ["hello", "big", "world"]
    assert inserted[0]["start"] <= inserted[1]["start"] <= inserted[2]["start"]


def test_retime_deletes_and_handles_empty():
    old = sentence("um this is it")
    assert text_of(retime(old, "this is it")) == "this is it"
    assert retime(old, "") == []
    assert [w["text"] for w in retime([], "fresh words")] == ["fresh", "words"]


def test_clean_and_overlaps():
    words = clean([{"word": " Hi ", "start": 1, "end": 0.5}, {"text": "", "start": 2, "end": 3}])
    assert words == [{"text": "Hi", "start": 1.0, "end": 1.01, "emph": None, "emoji": None, "br": False}]
    fixed = fix_overlaps([make_word("a", 0, 1), make_word("b", 0.5, 2)])
    assert fixed[0]["end"] == 0.5


# ── presets ──────────────────────────────────────────────────────────────────


def test_builtin_presets_load_and_their_fonts_are_bundled():
    builtin = presets.builtin()
    assert len(builtin) >= 15
    assert builtin[0].id == "punch"
    for p in builtin:
        assert p.name and p.description
        assert fonts.find(p.font) is not None, f"{p.id} uses missing font {p.font}"


def test_presets_clamp_bad_values_and_ignore_unknown_keys():
    p = Preset.from_dict({"size": 5, "mode": "nope", "text_color": "abc", "max_words": 0, "future": 1})
    assert p.size == 0.2 and p.mode == "group" and p.text_color == "#AABBCC" and p.max_words == 1
    assert Preset().merged({"position": 0.3}).position == 0.3


# ── layout ───────────────────────────────────────────────────────────────────


def test_cards_respect_limits_breaks_and_never_overlap():
    words = sentence("this is a very long sentence that keeps going. And another one starts here")
    words[2]["br"] = True
    p = Preset(max_words=3, max_chars=40)
    cards = layout.build_cards(words, p, 1080, 1920)
    texts = [[words[i]["text"] for i in c.indices] for c in cards]
    assert texts[0] == ["this", "is", "a"]  # forced break after "a"
    assert all(len(t) <= 3 for t in texts)
    assert any(t[-1] == "going." for t in texts)  # sentence end closes a caption
    assert all(a.end <= b.start + 1e-9 for a, b in zip(cards, cards[1:], strict=False))
    assert sum(len(c.indices) for c in cards) == len(words)


def test_cards_do_not_end_on_lead_in_words():
    words = sentence("it is going to get worse")
    cards = layout.build_cards(words, Preset(max_words=4, max_chars=40), 1080, 1920)
    assert [words[c.indices[-1]]["text"] for c in cards][0] != "to"


def test_wide_captions_shrink_to_fit_the_frame():
    words = sentence("internationalisation")
    card = layout.build_cards(words, Preset(size=0.1, max_chars=40), 1080, 1920)[0]
    assert 0 < card.scale < 1


def test_auto_emphasis_prefers_numbers_then_strong_words():
    assert layout.auto_emphasis(sentence("we made 300 dollars")) == 2
    assert layout.auto_emphasis(sentence("this is the secret")) == 3
    assert layout.auto_emphasis(sentence("it is so")) is None
    words = sentence("we made 300 dollars")
    words[2]["emph"] = False
    assert layout.auto_emphasis(words) != 2


def test_two_lines_only_when_needed():
    assert layout._lines(["short", "one"], 2, 20) == [[0, 1]]
    assert layout._lines(["a", "much", "longer", "caption", "here"], 2, 10) == [[0, 1, 2], [3, 4]]


# ── ASS ──────────────────────────────────────────────────────────────────────


def test_compile_writes_one_event_per_spoken_word_with_highlight():
    words = sentence("stop scrolling right now")
    c = ass.compile_captions(words, presets.get_builtin("punch"), 1080, 1920)
    events = [line for line in c.ass.splitlines() if line.startswith("Dialogue:")]
    assert len(events) == 4
    assert "PlayResX: 1080" in c.ass and "Montserrat Black" in c.ass
    assert "\\t(0,90," in events[0]  # entrance pop on the first word only
    assert "\\t(0,90," not in events[1]


def test_karaoke_box_and_glow_presets():
    words = sentence("fill this line in")
    karaoke = ass.compile_captions(words, presets.get_builtin("karaoke"), 1080, 1920).ass
    assert "\\kf" in karaoke and karaoke.count("Dialogue:") == 1
    boxed = ass.compile_captions(words, presets.get_builtin("boxed"), 1080, 1920).ass
    assert "Style: Box," in boxed and ",Box,," in boxed and ",Default,," in boxed
    neon = ass.compile_captions(words, presets.get_builtin("neon"), 1080, 1920).ass
    assert "\\blur" in neon and "\\bord0" in neon


def test_compile_escapes_braces_and_positions_emoji():
    words = sentence("money {money}")
    words[0]["emoji"] = "💰"
    c = ass.compile_captions(words, Preset(), 1080, 1920)
    assert "{money}" not in re.sub(r"\{\\[^}]*\}", "", c.ass.split("[Events]")[1])
    assert c.emoji and c.emoji[0]["emoji"] == "💰" and 0 < c.emoji[0]["y"] < 1920


def test_subtitle_files():
    words = sentence("hello there. how are you")
    p = presets.get_builtin("punch")
    c = ass.compile_captions(words, p, 1080, 1920)
    srt = export.to_srt(c, words, p)
    assert srt.startswith("1\n00:00:00,000 --> ") and "hello there." in srt  # original case and punctuation
    assert export.to_vtt(c, words, p).startswith("WEBVTT\n\n00:00:00.000 --> ")


# ── emoji, faces, media ──────────────────────────────────────────────────────


def test_emoji_file_names_and_bundled_set():
    assert emoji.file_name("🔥") == "emoji_u1f525"
    assert emoji.file_name("❤️") == "emoji_u2764"
    for e in emoji.COMMON:
        assert emoji.image_path(e, Path("/nonexistent"), download=False), f"{e} is not bundled"


def test_caption_position_moves_off_the_face():
    face = [{"t": i, "x": 0.3, "y": 0.55, "w": 0.4, "h": 0.2} for i in range(10)]
    y, why = faces.caption_position(face, 0.66, 0.08)
    assert y >= 0.75 + 0.04 or y <= 0.55 - 0.04, why
    assert faces.caption_position([], 0.66, 0.08) == (0.66, "no face found")
    clear = [{"t": 0, "x": 0.3, "y": 0.1, "w": 0.4, "h": 0.2}]
    assert faces.caption_position(clear, 0.66, 0.08)[0] == 0.66


@pytest.fixture
def clip(tmp_path: Path) -> Path:
    path = tmp_path / "clip.mp4"
    subprocess.run(
        [
            ffmpeg_bin(),
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=320x568:r=25:d=1.5",
            "-f",
            "lavfi",
            "-i",
            "sine=f=300:d=1.5",
            "-shortest",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            str(path),
        ],
        check=True,
    )
    return path


def test_render_mp4_and_transparent_overlay(clip: Path, tmp_path: Path):
    info = media.probe(clip)
    assert (info.width, info.height, info.has_audio) == (320, 568, True)
    words = sentence("pop pop caps", start=0.1, step=0.4)
    p = presets.get_builtin("punch")
    c = ass.compile_captions(words, p, info.width, info.height)
    progress: list[float] = []
    out = export.export(
        "mp4",
        c,
        words,
        p,
        clip,
        info,
        tmp_path / "out.mp4",
        fonts.BUNDLED_DIR,
        tmp_path / "emoji",
        tmp_path,
        on_progress=progress.append,
    )
    assert media.probe(out).has_audio and progress and progress[-1] > 0.9
    mov = export.export(
        "mov", c, words, p, clip, info, tmp_path / "out.mov", fonts.BUNDLED_DIR, tmp_path / "emoji", tmp_path
    )
    pix = subprocess.run(
        [ffprobe_bin(), "-v", "error", "-show_entries", "stream=pix_fmt", "-of", "csv=p=0", str(mov)],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "yuva" in pix


def test_probe_reports_displayed_size_of_rotated_phone_video(clip: Path, tmp_path: Path):
    rotated = tmp_path / "rotated.mp4"
    subprocess.run(
        [
            ffmpeg_bin(),
            "-v",
            "error",
            "-y",
            "-display_rotation",
            "90",
            "-i",
            str(clip),
            "-c",
            "copy",
            str(rotated),
        ],
        check=True,
    )
    info = media.probe(rotated)
    assert (info.width, info.height) == (568, 320)


def test_vocabulary_is_a_punctuated_glossary():
    from popcaps.engine.transcribe import glossary

    assert glossary(["popcaps", " Cialdini ", ""]) == "Glossary: popcaps, Cialdini."
    assert glossary([]) is None and glossary(None) is None


def test_waveform_peaks():
    import numpy as np

    audio = np.concatenate([np.zeros(16000, dtype=np.float32), np.ones(16000, dtype=np.float32) * 0.5])
    peaks = media.waveform(audio, points_per_second=10)
    assert len(peaks) == 20 and peaks[0] == 0 and peaks[-1] == 1.0


def _fake_ffmpeg(folder: Path, libass: bool) -> Path:
    folder.mkdir(parents=True)
    for name in ("ffmpeg", "ffprobe"):
        tool = folder / name
        listing = (
            " .. ass               V->V       Render ASS subtitles" if libass else " .. scale  V->V  Scale"
        )
        tool.write_text(f"#!/bin/sh\necho '{listing}'\n")
        tool.chmod(0o755)
    return folder / "ffmpeg"


def test_find_ffmpeg_prefers_a_build_that_can_draw_captions(tmp_path: Path, monkeypatch):
    plain = _fake_ffmpeg(tmp_path / "usr-bin", libass=False)  # like Homebrew's standard ffmpeg
    full = _fake_ffmpeg(tmp_path / "ffmpeg-full", libass=True)  # like Homebrew's keg-only ffmpeg-full
    monkeypatch.setenv("PATH", str(plain.parent))
    monkeypatch.delenv("POPCAPS_FFMPEG", raising=False)
    monkeypatch.delenv("HOMEBREW_PREFIX", raising=False)
    monkeypatch.setattr(media, "HOMEBREW_DIRS", (str(full.parent),))
    media.find_ffmpeg.cache_clear()
    try:
        found = media.find_ffmpeg()
        assert (found.ffmpeg, found.ffprobe, found.libass) == (str(full), str(full.parent / "ffprobe"), True)

        monkeypatch.setattr(media, "HOMEBREW_DIRS", ())
        media.find_ffmpeg.cache_clear()
        found = media.find_ffmpeg()
        assert found.ffmpeg == str(plain) and found.libass is False  # still usable, but captions are flagged
        assert "ffmpeg" in media.install_hint()

        monkeypatch.setenv("POPCAPS_FFMPEG", str(full.parent))  # an explicit folder works too
        media.find_ffmpeg.cache_clear()
        assert media.find_ffmpeg().ffmpeg == str(full)
    finally:
        media.find_ffmpeg.cache_clear()
