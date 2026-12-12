"""Gemini through the Google AI Studio REST API. One small client, no SDK, JSON answers only.

GEMINI_API_KEY comes from https://aistudio.google.com/apikey and lives in backend/orchestrator/.env.
Every caller keeps a rules fallback, so a missing key or a failed call never stops dispatch.
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

import httpx

logger = logging.getLogger(__name__)
GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"


def model_name() -> str:
    return (os.getenv("GEMINI_MODEL") or "gemini-flash-lite-latest").strip()


def gemma_model() -> str:
    """Open Gemma model on the same AI Studio key, used when Gemini is rate limited or down."""
    return (os.getenv("GEMMA_MODEL") or "gemma-3-27b-it").strip()


def api_key() -> str:
    return (os.getenv("GEMINI_API_KEY") or "").strip()


def available() -> bool:
    return bool(api_key())


def _body(system: str, prompt: str, max_tokens: int, temperature: float) -> dict[str, Any]:
    return {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens, "responseMimeType": "application/json"},
    }


def _gemma_body(system: str, prompt: str, max_tokens: int, temperature: float) -> dict[str, Any]:
    # Gemma on the Gemini API takes no system instruction and no JSON mode, so both go into the prompt.
    text = f"{system}\n\nAnswer with one JSON object only, no other text.\n\nINPUT\n{prompt}"
    return {"contents": [{"role": "user", "parts": [{"text": text}]}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens}}


FALLBACK_STATUS = {404, 429, 500, 503}


def parse_json(text: str) -> dict[str, Any]:
    """Models sometimes wrap JSON in a fence. Take the first object."""
    t = text.strip()
    m = re.search(r"\{.*\}", t, re.S)
    out = json.loads(m.group(0) if m else t)
    if not isinstance(out, dict):
        raise ValueError("model did not return a JSON object")
    return out


def _text_of(data: dict[str, Any]) -> str:
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
    return "".join(p.get("text", "") for p in parts).strip()


def generate_json(system: str, prompt: str, max_tokens: int = 400, temperature: float = 0.2, timeout: float = 12.0,
                  client: httpx.Client | None = None) -> dict[str, Any]:
    """Blocking call. Raises on any failure so the caller can fall back."""
    key = api_key()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not set")
    url = f"{GEMINI_BASE}/{model_name()}:generateContent"
    own = client is None
    c = client or httpx.Client(timeout=timeout)
    try:
        resp = c.post(url, headers={"x-goog-api-key": key, "Content-Type": "application/json"}, json=_body(system, prompt, max_tokens, temperature))
        resp.raise_for_status()
        return parse_json(_text_of(resp.json()))
    finally:
        if own:
            c.close()


async def agenerate_json(system: str, prompt: str, max_tokens: int = 400, temperature: float = 0.2, timeout: float = 12.0) -> dict[str, Any]:
    """Gemini first. If Gemini is rate limited or down, Gemma answers on the same key. The model that answered is
    returned under the key _model. Raises when both fail so the caller can fall back to rules."""
    key = api_key()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not set")
    headers = {"x-goog-api-key": key, "Content-Type": "application/json"}
    async with httpx.AsyncClient(timeout=timeout) as c:
        resp = await c.post(f"{GEMINI_BASE}/{model_name()}:generateContent", headers=headers, json=_body(system, prompt, max_tokens, temperature))
        if resp.status_code in FALLBACK_STATUS and os.getenv("GEMMA_FALLBACK", "1") != "0":
            logger.warning("gemini %s, falling back to %s", resp.status_code, gemma_model())
            g = await c.post(f"{GEMINI_BASE}/{gemma_model()}:generateContent", headers=headers, json=_gemma_body(system, prompt, max_tokens, temperature))
            g.raise_for_status()
            return {**parse_json(_text_of(g.json())), "_model": gemma_model()}
        resp.raise_for_status()
        return {**parse_json(_text_of(resp.json())), "_model": model_name()}
