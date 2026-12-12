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


_gemma_resolved: str | None = None
GEMMA_PREFERENCE = ("27b", "12b", "e4b", "4b", "e2b", "2b", "1b")


def gemma_model() -> str:
    """Open Gemma model on the same AI Studio key, used when Gemini is rate limited or down."""
    return (os.getenv("GEMMA_MODEL") or _gemma_resolved or "gemma-3-27b-it").strip()


_gemma_candidates: list[str] = []


async def gemma_candidates(client: "httpx.AsyncClient | None" = None) -> list[str]:
    """Gemma models this key can call, largest first. Cached for the process."""
    global _gemma_candidates
    if _gemma_candidates:
        return _gemma_candidates
    own = client is None
    c = client or httpx.AsyncClient(timeout=10.0)
    try:
        r = await c.get(f"{GEMINI_BASE}?pageSize=1000", headers={"x-goog-api-key": api_key()})
        r.raise_for_status()
        names = [m["name"].split("/", 1)[-1] for m in r.json().get("models", [])
                 if "gemma" in m.get("name", "") and "generateContent" in (m.get("supportedGenerationMethods") or [])]
        names.sort(key=lambda n: (next((i for i, k in enumerate(GEMMA_PREFERENCE) if k in n), 99), n))
        _gemma_candidates = names
    except Exception as exc:
        logger.warning("could not list gemma models, %s", exc)
    finally:
        if own:
            await c.aclose()
    return _gemma_candidates


async def resolve_gemma(client: "httpx.AsyncClient | None" = None) -> str:
    """The Gemma model to use. Once one has answered it is kept."""
    if os.getenv("GEMMA_MODEL") or _gemma_resolved:
        return gemma_model()
    cands = await gemma_candidates(client)
    return cands[0] if cands else gemma_model()


async def call_gemma(c: "httpx.AsyncClient", system: str, prompt: str, max_tokens: int, temperature: float) -> dict[str, Any]:
    """Tries each Gemma model this key offers until one answers, and remembers it."""
    global _gemma_resolved
    headers = {"x-goog-api-key": api_key(), "Content-Type": "application/json"}
    order = [gemma_model()] if (os.getenv("GEMMA_MODEL") or _gemma_resolved) else (await gemma_candidates(c) or [gemma_model()])
    last: Exception | None = None
    for m in order[:6]:
        try:
            g = await c.post(f"{GEMINI_BASE}/{m}:generateContent", headers=headers, json=_gemma_body(system, prompt, max(max_tokens, 256), temperature))
            g.raise_for_status()
            out = parse_json(_text_of(g.json()))
            _gemma_resolved = m
            return {**out, "_model": m}
        except Exception as exc:
            last = exc
            logger.warning("gemma %s failed, %s", m, getattr(getattr(exc, "response", None), "text", str(exc))[:200])
    raise RuntimeError(f"no gemma model answered, {last}")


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
    """Models sometimes wrap JSON in a fence or add text around it. Take the first complete object."""
    t = text.strip()
    dec = json.JSONDecoder()
    for i, ch in enumerate(t):
        if ch != "{":
            continue
        try:
            out, _ = dec.raw_decode(t, i)
        except ValueError:
            continue
        if isinstance(out, dict):
            return out
    out = json.loads(t)
    if not isinstance(out, dict):
        raise ValueError("model did not return a JSON object")
    return out


def _text_of(data: dict[str, Any]) -> str:
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
    return "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()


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
            logger.warning("gemini %s, falling back to Gemma", resp.status_code)
            return await call_gemma(c, system, prompt, max_tokens, temperature)
        resp.raise_for_status()
        return {**parse_json(_text_of(resp.json())), "_model": model_name()}


async def agenerate_media_json(system: str, prompt: str, data: bytes, mime: str, max_tokens: int = 500, temperature: float = 0.1,
                               timeout: float = 25.0) -> dict[str, Any]:
    """Gemini reads an image or an audio clip together with a prompt and answers JSON. Raises on failure."""
    import base64
    key = api_key()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not set")
    body = {"systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"inline_data": {"mime_type": mime, "data": base64.b64encode(data).decode()}}, {"text": prompt}]}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens, "responseMimeType": "application/json"}}
    first = (os.getenv("GEMINI_MEDIA_MODEL") or model_name()).strip()
    models = [m for m in dict.fromkeys([first, "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.5-flash"]) if m]
    errors: list[str] = []
    async with httpx.AsyncClient(timeout=timeout) as c:
        for model in models:
            try:
                r = await c.post(f"{GEMINI_BASE}/{model}:generateContent", headers={"x-goog-api-key": key, "Content-Type": "application/json"}, json=body)
                if r.status_code >= 400:
                    errors.append(f"{model} {r.status_code} {r.text[:120]}")
                    continue
                return {**parse_json(_text_of(r.json())), "_model": model}
            except Exception as exc:  # timeouts and bad JSON move on to the next model
                errors.append(f"{model} {type(exc).__name__}")
    raise RuntimeError("; ".join(errors)[:400])

