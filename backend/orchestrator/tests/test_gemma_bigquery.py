"""Gemma answers when Gemini is rate limited. Agent runs map to BigQuery rows."""
import asyncio

import httpx

from orchestrator.services import agents, bigquery_sink, gemini


class FakeResp:
    def __init__(self, status, text):
        self.status_code, self._text = status, text

    def json(self):
        return {"candidates": [{"content": {"parts": [{"text": self._text}]}}]}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("x", request=None, response=None)


def fake_client(responses, seen):
    class C:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, url, headers=None, json=None):
            seen.append((url, json))
            return responses.pop(0)
    return C


def test_gemma_answers_when_gemini_is_rate_limited(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    seen = []
    monkeypatch.setattr(httpx, "AsyncClient", fake_client([FakeResp(429, ""), FakeResp(200, '```json\n{"approve": true, "concerns": []}\n```')], seen))
    out = asyncio.run(agents.run("verifier", {"plan": []}))
    assert out["provider"] == "gemma" and out["model"].startswith("gemma") and out["approve"] is True
    assert "gemma" in seen[1][0] and "systemInstruction" not in seen[1][1]


def test_gemini_answer_is_labelled_gemini(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(httpx, "AsyncClient", fake_client([FakeResp(200, '{"approve": false, "concerns": ["x"]}')], []))
    out = asyncio.run(agents.run("verifier", {"plan": []}))
    assert out["provider"] == "gemini" and out["approve"] is False


def test_bigquery_row_and_off_by_default(monkeypatch):
    monkeypatch.delenv("BIGQUERY_ENABLED", raising=False)
    run = {"run_id": "r1", "finished_at": "2026-12-12T14:00:00Z", "city": "karachi", "agents": ["commander", "intel"],
           "incident": {"id": "i", "type": "fire", "severity": "high", "place": "Saddar"}, "seconds": 5.4,
           "dispatches": [{"callsign": "Fire 2", "unit_type": "fire_truck", "eta_min": 4}, {"callsign": "Ambulance 21", "unit_type": "ambulance", "eta_min": 6}],
           "verifier": {"approve": True}, "flags": ["unsure"], "uncovered": [], "summary": "ok", "trace": [{"type": "start"}]}
    row = bigquery_sink.row_of(run)
    assert row["n_agents"] == 2 and row["n_dispatched"] == 2 and row["mean_eta_min"] == 5.0 and row["flagged"] is True
    assert "trace" not in row["run_json"]
    assert asyncio.run(bigquery_sink.save_run(run)) is False
    assert asyncio.run(bigquery_sink.analytics())["source"] == "off"
