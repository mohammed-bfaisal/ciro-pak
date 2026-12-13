"""Camera vision, voice reports and Gemma discovery, with Gemini mocked."""
import asyncio

import httpx
from fastapi.testclient import TestClient

from orchestrator.services import camera_vision, gemini, voice_report


def test_camera_vision_reads_the_still(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    seen = {}

    async def fake(system, prompt, data, mime, **kw):
        seen["mime"], seen["n"] = mime, len(data)
        return {"sees": ["bus", "motorbikes"], "hazards": ["none"], "matches_report": "no", "traffic": "heavy", "note": "normal traffic", "_model": "gemini-x"}
    monkeypatch.setattr(gemini, "agenerate_media_json", fake)
    out = asyncio.run(camera_vision.look(24.8607, 67.0285, "fire"))
    assert out["camera"] == "khi-cam-saddar" and out["covers_scene"] is True
    assert out["matches_report"] == "no" and out["sees"] == ["bus", "motorbikes"] and out["vision_model"] == "gemini-x"
    assert seen["mime"] == "image/jpeg" and seen["n"] > 10000


def test_camera_vision_far_away_has_no_camera():
    assert asyncio.run(camera_vision.look(27.0, 68.0))["camera"] is None


def test_voice_report_extracts_and_geocodes(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")

    async def fake(system, prompt, data, mime, **kw):
        assert mime == "audio/webm"
        return {"transcript": "Saddar mein aag lagi hai", "english": "There is a fire in Saddar", "language": "ur", "type": "fire",
                "place": "Saddar", "injured": "", "hazards": "smoke", "severity": "high", "summary": "Fire in Saddar", "_model": "gemini-x"}
    monkeypatch.setattr(gemini, "agenerate_media_json", fake)
    out = asyncio.run(voice_report.analyse(b"x" * 2000, "audio/webm;codecs=opus", "karachi"))
    assert out["ok"] and out["type"] == "fire" and out["severity"] == "high"
    assert out["location"] and out["location"]["source"] == "gazetteer"


def test_voice_report_rejects_a_clip_with_no_speech(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")

    async def fake(system, prompt, data, mime, **kw):
        assert "Never guess" in system
        return {"transcript": "", "english": "", "language": "en", "type": "unknown", "place": "", "severity": "medium", "summary": "", "_model": "gemini-x"}
    monkeypatch.setattr(gemini, "agenerate_media_json", fake)
    out = asyncio.run(voice_report.analyse(b"x" * 2000, "audio/wav", "karachi"))
    assert out["ok"] is False and "No speech" in out["error"]


def test_voice_endpoint_rejects_empty_and_needs_key(monkeypatch):
    from orchestrator.app import create_app
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    c = TestClient(create_app())
    r = c.post("/api/report/voice", files={"file": ("a.webm", b"abc", "audio/webm")}, data={"city": "karachi"})
    assert r.status_code == 200 and r.json()["ok"] is False


def test_gemma_is_discovered_from_the_model_list(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.delenv("GEMMA_MODEL", raising=False)
    monkeypatch.setattr(gemini, "_gemma_resolved", None)

    class R:
        status_code = 200
        def raise_for_status(self): pass
        def json(self):
            return {"models": [{"name": "models/gemma-3-4b-it", "supportedGenerationMethods": ["generateContent"]},
                               {"name": "models/gemma-3-27b-it", "supportedGenerationMethods": ["generateContent"]},
                               {"name": "models/gemini-x", "supportedGenerationMethods": ["generateContent"]}]}

    class C:
        async def get(self, url, headers=None): return R()
    assert asyncio.run(gemini.resolve_gemma(C())) == "gemma-3-27b-it"


def test_parse_json_takes_first_object_with_trailing_text():
    from orchestrator.services.gemini import parse_json, _text_of
    assert parse_json('{"a": 1} {"b": 2} trailing') == {"a": 1}
    assert parse_json('Here it is ```json\n{"x": {"y": 2}}\n``` done') == {"x": {"y": 2}}
    data = {"candidates": [{"content": {"parts": [{"text": "thinking {not json", "thought": True}, {"text": '{"ok": true}'}]}}]}
    assert parse_json(_text_of(data)) == {"ok": True}


def test_camera_vision_uses_the_named_camera():
    from orchestrator.services import camera_vision
    cam, covers = camera_vision.pick_camera(24.8738, 66.9990, "khi-cam-lyari")
    assert cam["id"] == "khi-cam-lyari" and covers is True
    other, _ = camera_vision.pick_camera(24.8738, 66.9990, "no-such-camera")
    assert other is None or other["id"] != "no-such-camera"
    assert (camera_vision.FRAMES / "khi-cam-lyari.jpg").exists()
