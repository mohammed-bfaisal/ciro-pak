"""T-05 429 fallback tests. No network, no model downloads."""
import asyncio
import wave
from pathlib import Path

import httpx
import pytest

from orchestrator.services.verification_agent import LocalVerificationAgent
from orchestrator.services.whisper_worker import (
    TranscriptionResult, WhisperUnavailableError, WhisperWorker, is_retryable_provider_error,
)


def _status_error(code: int) -> httpx.HTTPStatusError:
    req = httpx.Request("POST", "https://example.test")
    return httpx.HTTPStatusError("boom", request=req, response=httpx.Response(code, request=req))


@pytest.fixture
def wav(tmp_path: Path) -> Path:
    p = tmp_path / "a.wav"
    with wave.open(str(p), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(b"\0\0" * 1600)
    return p


def _ok(provider: str) -> TranscriptionResult:
    return TranscriptionResult(text="fire", language="en", provider=provider, segments=[])


@pytest.mark.parametrize("code,expected", [(429, True), (500, True), (503, True), (400, False), (401, False)])
def test_retryable_status_codes(code, expected):
    assert is_retryable_provider_error(_status_error(code)) is expected


def test_network_errors_are_retryable():
    assert is_retryable_provider_error(httpx.ConnectTimeout("t"))
    assert not is_retryable_provider_error(ValueError("bad"))


def test_auto_mode_falls_back_from_groq_429_to_openai(wav, monkeypatch):
    w = WhisperWorker(mode="auto", groq_api_key="g", openai_api_key="o")
    calls = []

    async def fake(self, url, api_key, model, provider, audio_path, language_hint):
        calls.append(provider)
        if provider.startswith("groq"):
            raise _status_error(429)
        return _ok(provider)

    monkeypatch.setattr(WhisperWorker, "_transcribe_openai_compatible", fake)
    res = asyncio.run(w.transcribe(wav))
    assert calls == ["groq-whisper-large-v3", "openai-whisper-1"]
    assert res.provider == "openai-whisper-1"


def test_auto_mode_falls_back_to_local_when_all_cloud_fail(wav, monkeypatch):
    w = WhisperWorker(mode="auto", groq_api_key="g")

    async def boom(self, **kw):
        raise _status_error(429)

    async def local(self, audio_path, language_hint):
        return _ok("local")

    monkeypatch.setattr(WhisperWorker, "_transcribe_openai_compatible", boom)
    monkeypatch.setattr(WhisperWorker, "_transcribe_local_transformers", local)
    assert asyncio.run(w.transcribe(wav)).provider == "local"


def test_explicit_groq_mode_does_not_hide_a_429(wav, monkeypatch):
    w = WhisperWorker(mode="groq", groq_api_key="g")

    async def boom(self, **kw):
        raise _status_error(429)

    monkeypatch.setattr(WhisperWorker, "_transcribe_openai_compatible", boom)
    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(w.transcribe(wav))


def test_bad_request_is_not_retried_in_auto_mode(wav, monkeypatch):
    w = WhisperWorker(mode="auto", groq_api_key="g", openai_api_key="o")

    async def boom(self, **kw):
        raise _status_error(401)

    monkeypatch.setattr(WhisperWorker, "_transcribe_openai_compatible", boom)
    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(w.transcribe(wav))


def test_explicit_groq_without_key_is_unavailable(wav):
    with pytest.raises(WhisperUnavailableError):
        asyncio.run(WhisperWorker(mode="groq").transcribe(wav))


def test_openrouter_429_leaves_the_heuristic_verdict_intact(monkeypatch):
    agent = LocalVerificationAgent(openrouter_api_key="k")

    class Boom:
        def __init__(self, *a, **k): ...
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, *a, **k): raise _status_error(429)

    monkeypatch.setattr(httpx, "AsyncClient", Boom)
    assert asyncio.run(agent._optional_llm_check("fire in Saddar", 0.7)) is None
