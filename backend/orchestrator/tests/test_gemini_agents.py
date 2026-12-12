"""Gemini agents with the network mocked. The model can never invent a unit and a failure must fall back."""
import asyncio
import httpx
import pytest

from orchestrator.services import agents, gemini


def _fake_client(payload: dict, status: int = 200):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-goog-api-key"] == "test-key"
        return httpx.Response(status, json=payload)
    return httpx.Client(transport=httpx.MockTransport(handler))


def _gem(text: str) -> dict:
    return {"candidates": [{"content": {"parts": [{"text": text}]}}]}


def test_generate_json_parses_fenced_json(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    out = gemini.generate_json("s", "p", client=_fake_client(_gem('```json\n{"extra":["ambulance"]}\n```')))
    assert out == {"extra": ["ambulance"]}


def test_missing_key_falls_back(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    out = asyncio.run(agents.run("triage", {}))
    assert out["provider"] == "fallback" and out["fallbackReason"] == "gemini_key_missing"


def test_dispatcher_drops_invented_and_duplicate_units():
    ctx = {"candidates": {"ambulance": [{"id": "A1"}, {"id": "A2"}], "police_unit": [{"id": "P1"}]}}
    raw = {"picks": [{"type": "ambulance", "unit_id": "A9", "reason": "x"}, {"type": "ambulance", "unit_id": "A2", "reason": "ok"}, {"type": "police_unit", "unit_id": "P1"}, {"type": "police_unit", "unit_id": "P1"}]}
    out = agents._clean_dispatcher(raw, ctx)
    assert [(p["type"], p["unit_id"]) for p in out["picks"]] == [("ambulance", "A2"), ("police_unit", "P1")]


def test_dispatcher_with_no_valid_pick_raises():
    with pytest.raises(ValueError):
        agents._clean_dispatcher({"picks": [{"type": "ambulance", "unit_id": "nope"}]}, {"candidates": {"ambulance": [{"id": "A1"}]}})


def test_triage_filters_unknown_types_and_caps_at_two():
    out = agents._clean_triage({"extra": ["ambulance", "tank", "fire_truck", "rescue_team"], "reason": "r"})
    assert out["extra"] == ["ambulance", "fire_truck"]


def test_model_error_returns_fallback(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    async def boom(*a, **k):
        raise RuntimeError("down")
    monkeypatch.setattr(gemini, "agenerate_json", boom)
    out = asyncio.run(agents.run("verifier", {"plan": []}))
    assert out["provider"] == "fallback" and out["fallbackReason"] == "gemini_unavailable"


def test_good_answer_is_labelled_gemini(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    async def ok(*a, **k):
        return {"approve": False, "concerns": ["far unit"]}
    monkeypatch.setattr(gemini, "agenerate_json", ok)
    out = asyncio.run(agents.run("verifier", {"plan": []}))
    assert out["provider"] == "gemini" and out["approve"] is False and out["concerns"] == ["far unit"]
