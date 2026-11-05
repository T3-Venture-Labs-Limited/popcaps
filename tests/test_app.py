import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from popcaps import db, projects
from popcaps.api import create_app
from popcaps.cli import main
from popcaps.engine import fonts
from popcaps.engine.media import ffmpeg_bin


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app(start_worker=False))


def run_jobs() -> None:
    while projects.run_next():
        pass


def upload(client: TestClient, video: Path) -> dict:
    with video.open("rb") as f:
        response = client.post("/api/projects", files={"file": (video.name, f, "video/mp4")})
    assert response.status_code == 200, response.text
    return response.json()


def test_upload_prepare_edit_and_export(client: TestClient, video: Path, fake_transcribe):
    project = upload(client, video)
    assert project["status"] == "preparing" and project["title"] == "My Clip"
    run_jobs()

    project = client.get(f"/api/projects/{project['id']}").json()
    assert project["status"] == "ready", project["error"]
    assert (project["width"], project["height"]) == (360, 640)
    assert len(project["words"]) == 12 and project["language"] == "en"
    assert client.get(f"/api/projects/{project['id']}/preview").status_code == 200
    assert len(client.get(f"/api/projects/{project['id']}/peaks").json()) > 100
    assert client.get(f"/api/projects/{project['id']}/poster").status_code == 200

    # Live preview from unsaved edits, with the same compiler as the export.
    compiled = client.post(f"/api/projects/{project['id']}/compile", json={"preset_id": "boxed"}).json()
    assert "Style: Box," in compiled["ass"] and compiled["cards"] and compiled["position_reason"] == "preset"
    assert any(project["words"][i]["text"] == "300" for c in compiled["cards"] for i in c["emphasis"])

    # Fix a word: timing is kept.
    edited = client.post(
        f"/api/projects/{project['id']}/edit", json={"start": 9, "end": 10, "text": "one whole"}
    ).json()
    words = edited["words"]
    assert [w["text"] for w in words[9:11]] == ["one", "whole"]
    assert words[9]["start"] == project["words"][9]["start"]
    words[0]["emoji"] = "🔥"
    patched = client.patch(
        f"/api/projects/{project['id']}",
        json={
            "words": words,
            "preset_id": "comic",
            "style": {"text_color": "#00FF00", "bogus": 1},
            "layout": {"position": 0.5},
        },
    ).json()
    assert patched["preset_id"] == "comic" and patched["style"] == {"text_color": "#00FF00"}
    compiled = client.post(f"/api/projects/{project['id']}/compile", json={}).json()
    assert compiled["position"] == 0.5 and compiled["emoji"][0]["url"].endswith("emoji_u1f525.png")
    assert client.get(compiled["emoji"][0]["url"]).headers["content-type"] == "image/png"

    job = client.post(f"/api/projects/{project['id']}/exports", json={"formats": ["mp4", "srt"]}).json()
    run_jobs()
    job = client.get(f"/api/jobs/{job['id']}").json()
    assert job["status"] == "done", job["error"]
    names = [o["name"] for o in job["outputs"]]
    assert names == ["my-clip.mp4", "my-clip.srt"]
    srt = client.get(f"/api/jobs/{job['id']}/files/my-clip.srt").text
    assert "one whole" in srt
    assert client.get(f"/api/jobs/{job['id']}/files/../../secret").status_code == 404

    assert client.delete(f"/api/projects/{project['id']}").json() == {"deleted": project["id"]}
    assert client.get(f"/api/projects/{project['id']}").status_code == 404
    assert not projects.folder(project["id"]).joinpath("preview.mp4").exists()


def test_line_edits_time_added_words_between_their_real_neighbours():
    from popcaps.engine.words import make_word

    words = [make_word("diminished", 9.18, 9.48), make_word("very", 9.5, 9.86)]
    words.append(make_word("rapidly", 9.86, 10.3))
    out = projects.edit_text(words, 0, 1, "diminished super fast")
    assert [w["text"] for w in out] == ["diminished", "super", "fast", "very", "rapidly"]
    assert out[0]["start"] == 9.18 and out[3]["end"] == 9.86 and out[4]["start"] == 9.86
    assert all(a["end"] <= b["start"] + 1e-9 for a, b in zip(out, out[1:], strict=False))
    assert all(w["end"] - w["start"] >= 0.05 for w in out)


def test_retranscribe_uses_vocabulary_and_failures_keep_the_project(
    client, video, fake_transcribe, monkeypatch
):
    project = upload(client, video)
    run_jobs()
    client.post(
        f"/api/projects/{project['id']}/transcribe", json={"vocabulary": ["Acme", " "], "model": "small"}
    )
    run_jobs()
    assert fake_transcribe[-1]["vocabulary"] == ["Acme"] and fake_transcribe[-1]["model"] == "small"

    def broken(audio, **kwargs):
        raise RuntimeError("model went away")

    monkeypatch.setattr("popcaps.engine.transcribe.transcribe", broken)
    client.post(f"/api/projects/{project['id']}/transcribe", json={})
    run_jobs()
    after = client.get(f"/api/projects/{project['id']}").json()
    assert after["status"] == "ready" and "model went away" in after["error"] and after["words"]


def test_failed_prepare_and_retry(client, tmp_path, fake_transcribe):
    silent = tmp_path / "silent.mp4"
    import subprocess

    subprocess.run(
        [
            ffmpeg_bin(),
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=s=64x64:d=1",
            "-pix_fmt",
            "yuv420p",
            str(silent),
        ],
        check=True,
    )
    project = upload(client, silent)
    run_jobs()
    failed = client.get(f"/api/projects/{project['id']}").json()
    assert failed["status"] == "failed" and "no sound" in failed["error"]
    assert client.post(f"/api/projects/{project['id']}/retry").status_code == 200
    assert client.post(f"/api/projects/{project['id']}/exports", json={"formats": ["mp4"]}).status_code == 409


def test_rejects_non_videos_and_bad_links(client, tmp_path):
    note = tmp_path / "notes.txt"
    note.write_text("hi")
    with note.open("rb") as f:
        assert client.post("/api/projects", files={"file": ("notes.txt", f)}).status_code == 400
    assert client.post("/api/projects/link", json={"url": "ftp://example.com/x"}).status_code == 400


def test_styles_fonts_and_settings(client):
    styles = client.get("/api/presets").json()
    assert styles[0]["id"] == "punch" and all(s["builtin"] for s in styles)
    saved = client.post(
        "/api/presets", json={"name": "My brand", "preset_id": "punch", "style": {"active_color": "#123456"}}
    ).json()
    assert saved["id"].startswith("my-") and saved["active_color"] == "#123456" and not saved["builtin"]
    assert client.get("/api/presets").json()[0]["id"] == saved["id"]
    assert client.delete("/api/presets/punch").status_code == 400
    client.delete(f"/api/presets/{saved['id']}")

    font_list = client.get("/api/fonts").json()
    assert any(f["name"] == "Montserrat Black" for f in font_list)
    assert client.get(font_list[0]["url"]).status_code == 200
    source = fonts.BUNDLED_DIR / "Bangers-Regular.ttf"
    with source.open("rb") as f:
        uploaded = client.post("/api/fonts", files={"file": ("MyBrand.ttf", f)}).json()
    assert uploaded["name"] == "Bangers" and not uploaded["bundled"]
    with source.open("rb") as f:
        assert client.post("/api/fonts", files={"file": ("x.woff2", f)}).status_code == 400

    client.put("/api/settings", json={"values": {"openrouter_api_key": "sk-or-v1-abcdefghijkl"}})
    key = next(s for s in client.get("/api/settings").json() if s["key"] == "openrouter_api_key")
    assert key["value"] == "sk-••••ijkl" and key["source"] == "app"
    client.put("/api/settings", json={"values": {"openrouter_api_key": key["value"]}})  # masked: unchanged
    assert db.get_setting("openrouter_api_key") == "sk-or-v1-abcdefghijkl"
    assert client.put("/api/settings", json={"values": {"nope": "1"}}).status_code == 400


def test_responses_are_cross_origin_isolated_for_the_preview(client):
    response = client.get("/api/health")
    assert response.headers["cross-origin-embedder-policy"] == "require-corp"
    assert response.headers["cross-origin-opener-policy"] == "same-origin"
    names = {c["name"] for c in response.json()["checks"]}
    assert {"ffmpeg", "captions", "transcription", "ai"} <= names


def test_ai_styling_marks_words_the_user_can_change(client, video, fake_transcribe, monkeypatch):
    project = upload(client, video)
    run_jobs()

    cards = client.post(f"/api/projects/{project['id']}/compile", json={}).json()["cards"]
    first, second = next(c["indices"][:2] for c in cards if len(c["indices"]) >= 2)

    class FakeModel:
        def complete_json(self, system, user, schema, name):
            assert "7:300" in user
            return {"emphasis": [first, second], "emoji": [{"word": second, "emoji": "💰"}]}

    monkeypatch.setattr("popcaps.llm.get_llm", lambda model=None: FakeModel())
    words = client.post(f"/api/projects/{project['id']}/ai").json()["words"]
    assert words[first]["emph"] is True and words[second]["emph"] is False  # one emphasis per caption
    assert words[second]["emoji"] == "💰"
    assert sum(1 for w in words if w["emph"]) == 1


def test_cli_caption_end_to_end(video, tmp_path, fake_transcribe, capsys):
    out = tmp_path / "out"
    code = main(
        [
            "caption",
            str(video),
            "--preset",
            "karaoke",
            "--format",
            "mp4,vtt",
            "--vocab",
            "Acme",
            "--out",
            str(out),
            "--json",
        ]
    )
    result = json.loads(capsys.readouterr().out)
    assert code == 0, result
    assert result["style"] == "karaoke" and result["words"] == 12
    assert {f["format"] for f in result["files"]} == {"mp4", "vtt"}
    assert all(Path(f["file"]).parent == out for f in result["files"])
    assert fake_transcribe[0]["vocabulary"] == ["Acme"]
    assert main(["caption", str(video), "--preset", "nope", "--json"]) == 1
    assert main(["presets", "--json"]) == 0
