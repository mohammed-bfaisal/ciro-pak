"""Dispatch agents backed by Gemini. Three roles, each answers JSON and each answer is validated here.

triage     decides which unit types an incident needs, beyond the planned ones.
dispatcher chooses one unit per needed type from candidates the client already filtered and routed.
verifier   reviews a finished plan and may veto it.

The model never invents a unit. Any id it returns that is not in the candidate list is thrown away, and a bad or missing
answer returns provider "fallback" so the console uses its rules (spec 6.2 rule 1).
"""
from __future__ import annotations

import logging
from typing import Any

from . import gemini

logger = logging.getLogger(__name__)
UNIT_TYPES = ["ambulance", "fire_truck", "rescue_team", "police_unit", "water_tanker", "medical_outreach"]

SYSTEM = {
    "triage": "You are the triage agent of an emergency dispatch console in Pakistan. Decide which extra unit types an incident needs "
              "beyond the planned ones. Be conservative. Reply with JSON only, {\"extra\":[unit types],\"reason\":\"one short sentence\"}. "
              f"Allowed unit types {UNIT_TYPES}. At most 2 extra.",
    "dispatcher": "You are the dispatcher agent. For each needed unit type pick exactly one unit id from the candidates given. Prefer the shortest road "
                  "distance, but you may pick a farther unit when it keeps the nearest unit free for a bigger incident nearby. Reply with JSON only, "
                  "{\"picks\":[{\"type\":\"...\",\"unit_id\":\"...\",\"reason\":\"short\"}]}. Use only ids from the candidates.",
    "verifier": "You are the verifier agent. Check a dispatch plan for real mistakes only. A unit used twice means the same unit_id appears twice, "
                "different ids are different units even if the type repeats. A primary need left uncovered is a mistake. A farther unit is NOT a mistake "
                "when its reason explains it, for example keeping the nearest unit free for a more severe incident nearby. Approve a sound plan. "
                "Reply with JSON only, {\"approve\":true|false,\"concerns\":[\"short\"]}.",
}


def _fallback(role: str, reason: str) -> dict[str, Any]:
    return {"provider": "fallback", "role": role, "fallbackReason": reason}


def _clean_triage(raw: dict[str, Any]) -> dict[str, Any]:
    extra = [x for x in (raw.get("extra") or []) if x in UNIT_TYPES][:2]
    return {"extra": extra, "reason": str(raw.get("reason") or "")[:200]}


def _clean_dispatcher(raw: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    cands = ctx.get("candidates") or {}
    allowed = {t: {c["id"] for c in lst if isinstance(c, dict) and "id" in c} for t, lst in cands.items() if isinstance(lst, list)}
    used: set[str] = set()
    picks = []
    for p in raw.get("picks") or []:
        t, uid = p.get("type"), p.get("unit_id")
        if t in allowed and uid in allowed[t] and uid not in used:
            used.add(uid)
            picks.append({"type": t, "unit_id": uid, "reason": str(p.get("reason") or "")[:200]})
    if not picks:
        raise ValueError("no valid picks")
    return {"picks": picks}


def _clean_verifier(raw: dict[str, Any]) -> dict[str, Any]:
    return {"approve": bool(raw.get("approve", True)), "concerns": [str(c)[:200] for c in (raw.get("concerns") or [])][:4]}


async def run(role: str, context: dict[str, Any]) -> dict[str, Any]:
    if role not in SYSTEM:
        raise ValueError("unknown role")
    if not gemini.available():
        return _fallback(role, "gemini_key_missing")
    import json
    prompt = json.dumps(context, ensure_ascii=False)[:6000]
    try:
        raw = await gemini.agenerate_json(SYSTEM[role], prompt, max_tokens=500, temperature=0.1)
        used = str(raw.pop("_model", gemini.model_name()))
        body = {"triage": lambda: _clean_triage(raw), "dispatcher": lambda: _clean_dispatcher(raw, context), "verifier": lambda: _clean_verifier(raw)}[role]()
    except Exception as exc:
        logger.warning("gemini %s agent failed, %s", role, exc)
        return _fallback(role, "gemini_unavailable")
    return {"provider": "gemma" if used.startswith("gemma") else "gemini", "model": used, "role": role, **body}
