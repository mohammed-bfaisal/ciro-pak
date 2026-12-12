"""The call verification agent asks Gemini for a second opinion, clamped, and keeps working without it."""
import asyncio

from orchestrator.models import VerificationRequest
from orchestrator.services import gemini
from orchestrator.services.verification_agent import LocalVerificationAgent

REQ = VerificationRequest(incident_id="i1", call_id="c1", transcript="Saddar mein Empress Market ke paas dukaan mein aag lagi hai, bohat dhuan hai, do log behosh hain")


def test_gemini_audit_moves_score_within_limits(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    base = asyncio.run(LocalVerificationAgent().verify(REQ))

    async def fake(system, prompt, **kw):
        return {"verdict": "doubtful", "adjust": -0.9, "note": "caller laughs"}
    monkeypatch.setattr(gemini, "agenerate_json", fake)
    out = asyncio.run(LocalVerificationAgent().verify(REQ))
    text = out.model_dump_json()
    assert "Gemini audit (doubtful)" in text and "llm_doubtful" in text
    b = base.model_dump().get("credibility_score") or base.model_dump().get("score")
    a = out.model_dump().get("credibility_score") or out.model_dump().get("score")
    if a is not None and b is not None:
        assert b - a <= 0.151


def test_gemini_failure_is_ignored(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")

    async def boom(*a, **k):
        raise RuntimeError("down")
    monkeypatch.setattr(gemini, "agenerate_json", boom)
    out = asyncio.run(LocalVerificationAgent().verify(REQ))
    assert "Gemini audit" not in out.model_dump_json()
