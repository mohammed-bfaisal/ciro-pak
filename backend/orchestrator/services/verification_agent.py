from __future__ import annotations

import json
import re
from typing import Any

import httpx

from ..models import (
    ExtractedIncidentInfo,
    VerificationRequest,
    VerificationResponse,
)
from .geocoder import find_mentioned_cities, geocode_transcript


class VerificationAgentError(RuntimeError):
    """Raised when the external verification agent is unreachable or returns an error."""


FIRE_KEYWORDS = {
    "fire", "flames", "smoke", "burning", "blaze", "inferno", "short circuit",
    "aag", "dhuwan", "dhuan", "jal raha", "jal rahi", "jal gaya", "jal gayi",
    "shola", "fire brigade",
}
FLOOD_KEYWORDS = {
    "flood", "flooding", "water", "submerged", "breach", "overflow", "drain",
    "paani", "pani", "sailaab", "selab", "doob", "nullah", "rainwater",
}
ACCIDENT_KEYWORDS = {
    "accident", "crash", "collision", "collided", "pileup", "overturned", "hit", "injured",
    "hadsa", "takkar", "zakhmi", "gaari", "bus", "truck", "motorcycle",
}
COLLAPSE_INFRA_KEYWORDS = {
    "collapse", "collapsed", "sinkhole", "gas leak", "pipeline", "blast",
    "explosion", "bridge", "wall", "building", "imarat", "gira", "dhamaka",
}
MEDICAL_KEYWORDS = {
    "medical", "ambulance", "unconscious", "breathing", "heatstroke", "heatwave",
    "bleeding", "casualties", "patient", "behosh", "mareez", "hospital",
}
PROTEST_KEYWORDS = {
    "protest", "crowd", "riot", "roadblock", "demonstration", "mob", "jalsa",
    "dharna", "ehtijaj", "pathrao",
}
CONCRETE_DETAIL_KEYWORDS = {
    "floor", "shop", "shops", "market", "people", "trapped", "injured", "thick", "spreading",
    "blocked", "urgent", "urgently", "immediately", "jaldi", "bhejen", "bhejo", "cars", "roof",
    "street", "road", "plaza", "ground", "hospital", "rescue", "1122", "collided", "zakhmi",
}
VAGUENESS_PHRASES = [
    "maybe", "i don't know", "i dont know", "not sure", "someone said",
    "heard something", "somewhere", "probably", "might be", "pata nahi",
    "shayad", "kisi ne kaha", "lagta hai shayad", "confirm nahi",
]
HOAX_OR_NEGATION_PHRASES = [
    "just kidding", "just testing", "test call", "prank", "false alarm",
    "nothing happened", "no emergency", "actually fine", "everything is fine",
    "cancel", "never mind", "nevermind", "koi masla nahi", "kuch nahi hua",
    "mazak", "jhoot", "galti se",
]
CONTRADICTORY_PAIRS = [
    ({"fire", "aag", "burning", "blaze"}, {"no smoke", "no fire", "nothing burning", "aag nahi", "dhuwan nahi"}),
    ({"flood", "sailaab", "paani"}, {"completely dry", "no water", "paani nahi", "dry road"}),
    ({"massive", "huge", "critical", "severe", "bahut bada"}, {"no damage", "minor scratch", "nothing serious", "koi nuqsan nahi"}),
]


def _has_phrase(lowered_text: str, phrase: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", lowered_text) is not None


def _count_keyword_hits(lowered_text: str, keywords: set[str]) -> int:
    return sum(1 for k in keywords if _has_phrase(lowered_text, k))


def _classify_incident(transcript: str) -> tuple[str, str, str]:
    lowered = transcript.lower()
    if any(_has_phrase(lowered, k) for k in FIRE_KEYWORDS):
        return "fire", "high", "fire_truck"
    if any(_has_phrase(lowered, k) for k in FLOOD_KEYWORDS):
        return "flood", "high", "rescue_team"
    if any(_has_phrase(lowered, k) for k in ACCIDENT_KEYWORDS):
        return "accident", "high", "ambulance"
    if any(_has_phrase(lowered, k) for k in COLLAPSE_INFRA_KEYWORDS):
        return "infrastructure", "critical", "rescue_team"
    if any(_has_phrase(lowered, k) for k in MEDICAL_KEYWORDS):
        return "heatwave", "high", "ambulance"
    if any(_has_phrase(lowered, k) for k in PROTEST_KEYWORDS):
        return "protest", "medium", "police_unit"
    return "unknown", "low", "rescue_team"


class LocalVerificationAgent:
    """Non-rubber-stamp verification engine implementing Zaryab's contract."""

    def __init__(
        self,
        threshold: float = 0.65,
        openrouter_api_key: str | None = None,
        openrouter_model: str = "openrouter/free",
    ) -> None:
        self.threshold = threshold
        self.openrouter_api_key = openrouter_api_key
        self.openrouter_model = openrouter_model

    async def verify(self, req: VerificationRequest) -> VerificationResponse:
        transcript = req.transcript.strip()
        lowered = transcript.lower()
        words = re.findall(r"[\w\u0600-\u06FF'-]+", transcript)

        flags: list[str] = []
        reasons: list[str] = []

        if len(words) < 4:
            return VerificationResponse(
                confidence_score=0.12,
                decision="fail",
                passed=False,
                threshold=self.threshold,
                reasoning="Transcript is too short or unintelligible to verify an actionable emergency.",
                flags=["insufficient_detail"],
                factors={
                    "specificity": 0.05,
                    "geographic_clarity": 0.0,
                    "coherence": 0.07,
                    "corroboration": 0.0,
                    "contradiction_penalty": 0.0,
                },
                extracted_incident=None,
                agent_source="zaryab-compatible-local",
            )

        # 1. Incident classification & specificity
        raw_type, severity, required_resource = _classify_incident(transcript)
        concrete_hits = _count_keyword_hits(lowered, CONCRETE_DETAIL_KEYWORDS)
        has_hazard = raw_type != "unknown"
        specificity = 0.0
        if has_hazard:
            specificity += 0.20
            reasons.append(f"Identified clear emergency type ({raw_type})")
        else:
            flags.append("unclear_incident_type")
            reasons.append("No specific emergency hazard identified in speech")

        specificity += min(0.14, concrete_hits * 0.035)
        if concrete_hits >= 2:
            reasons.append(f"Report includes {concrete_hits} concrete situational details")

        # 2. Geographic clarity & landmark grounding
        # Avoid false city-conflict on "Karachi Company" (a famous Islamabad landmark)
        normalized_for_cities = lowered.replace("karachi company", "g-9 markaz")
        mentioned_cities = find_mentioned_cities(normalized_for_cities)
        geo_match = geocode_transcript(transcript, fallback_city=req.city)

        geographic_clarity = 0.0
        if geo_match.matched_keyword != "default_city":
            if geo_match.matched_keyword in mentioned_cities and len(geo_match.matched_keyword) <= 12 and geo_match.matched_keyword == geo_match.city:
                # Only city name, no neighborhood/landmark
                geographic_clarity = 0.14
                flags.append("missing_landmark")
                reasons.append(f"Mentions city ({geo_match.city}) without a specific street or landmark")
            else:
                geographic_clarity = 0.28
                reasons.append(f"Grounded to recognizable landmark: {geo_match.label}")
        else:
            flags.append("missing_location")
            reasons.append("No recognizable landmark or city specified in caller report")

        # 3. Coherence vs vagueness
        vagueness_hits = [p for p in VAGUENESS_PHRASES if p in lowered]
        coherence = 0.24 if len(words) >= 8 else 0.14
        if vagueness_hits:
            coherence = max(0.04, coherence - 0.10 * len(vagueness_hits))
            flags.append("vague_or_hearsay")
            reasons.append(f"Vague/hearsay phrasing detected ({', '.join(vagueness_hits[:2])})")

        # 4. Call metadata corroboration
        corroboration = 0.08
        if req.call_duration_seconds is None or req.call_duration_seconds >= 3.0:
            corroboration += 0.06
        if req.caller_number and req.caller_number != "unknown":
            corroboration += 0.02

        # 5. Contradiction & hoax penalties
        penalty = 0.0
        if len(mentioned_cities) > 1:
            penalty += 0.35
            flags.append("conflicting_locations")
            reasons.append(f"Conflicting locations mentioned in single call: {', '.join(mentioned_cities)}")

        hoax_hits = [p for p in HOAX_OR_NEGATION_PHRASES if p in lowered]
        if hoax_hits:
            penalty += 0.45
            flags.append("self_contradiction_or_retraction")
            reasons.append(f"Caller negated or retracted emergency ({', '.join(hoax_hits[:2])})")

        for pos_set, neg_set in CONTRADICTORY_PAIRS:
            if any(p in lowered for p in pos_set) and any(n in lowered for n in neg_set):
                penalty += 0.35
                flags.append("contradictory_details")
                reasons.append("Contradictory hazard vs impact statements detected")
                break

        raw_score = specificity + geographic_clarity + coherence + corroboration - penalty
        score = round(max(0.0, min(1.0, raw_score)), 3)

        # Gemini review. A second opinion on credibility that can move the score a little, never decide alone.
        from . import gemini as _gemini
        if _gemini.available():
            audit = await self._gemini_audit(transcript, score, flags)
            if audit:
                score = round(max(0.0, min(1.0, score + audit["adjust"])), 3)
                reasons.append(f"{'Gemma' if audit['model'].startswith('gemma') else 'Gemini'} audit ({audit['verdict']}): {audit['note']}")
                if audit["verdict"] == "doubtful" and "llm_doubtful" not in flags:
                    flags.append("llm_doubtful")
        elif self.openrouter_api_key:
            llm_note = await self._optional_llm_check(transcript, score)
            if llm_note:
                reasons.append(llm_note)

        has_hard_flag = any(
            f in flags
            for f in ("conflicting_locations", "self_contradiction_or_retraction", "contradictory_details")
        )

        if score >= self.threshold and not has_hard_flag:
            decision = "pass"
            passed = True
        elif score >= 0.45 and not has_hard_flag:
            decision = "review"
            passed = False
        else:
            decision = "fail"
            passed = False

        # Map 'fire' to frontend CrisisType 'infrastructure' while preserving fire_truck requirement
        frontend_crisis_type = "infrastructure" if raw_type == "fire" else raw_type
        title_prefix = {
            "fire": "Fire emergency",
            "flood": "Flood / water emergency",
            "accident": "Traffic collision",
            "infrastructure": "Structural / utility emergency",
            "heatwave": "Medical / heat emergency",
            "protest": "Crowd / civil disturbance",
            "unknown": "Unverified report",
        }.get(raw_type, "Reported incident")

        extracted = ExtractedIncidentInfo(
            crisis_type=frontend_crisis_type,
            severity=severity,  # type: ignore[arg-type]
            title=f"{title_prefix} near {geo_match.label}",
            location_text=geo_match.label,
            city=geo_match.city,
            lat=geo_match.lat,
            lng=geo_match.lng,
            required_resource_type=required_resource,
            affected_population=650 if severity in {"high", "critical"} else 200,
        )

        return VerificationResponse(
            confidence_score=score,
            decision=decision,  # type: ignore[arg-type]
            passed=passed,
            threshold=self.threshold,
            reasoning="; ".join(reasons),
            flags=flags,
            factors={
                "specificity": round(specificity, 3),
                "geographic_clarity": round(geographic_clarity, 3),
                "coherence": round(coherence, 3),
                "corroboration": round(corroboration, 3),
                "contradiction_penalty": round(-penalty, 3),
            },
            extracted_incident=extracted,
            agent_source="zaryab-compatible-local",
        )

    async def _gemini_audit(self, transcript: str, heuristic_score: float, flags: list[str]) -> dict[str, Any] | None:
        """Gemini reads the call like a senior call taker. Its adjustment is clamped to plus or minus 0.15."""
        from . import gemini as _gemini
        try:
            raw = await _gemini.agenerate_json(
                "You audit emergency call transcripts from Pakistan in English, Urdu or Roman Urdu for a dispatch centre. "
                "Judge whether the caller describes a real, specific, consistent emergency. Watch for retractions, contradictions, "
                "jokes, vague places. Reply with JSON only, {\"verdict\":\"credible\"|\"uncertain\"|\"doubtful\",\"adjust\":number between -0.15 and 0.15,\"note\":\"one short sentence\"}.",
                json.dumps({"transcript": transcript[:3000], "heuristic_score": heuristic_score, "heuristic_flags": flags}, ensure_ascii=False),
                max_tokens=200, temperature=0.1, timeout=8.0)
        except Exception:
            return None
        used = str(raw.pop("_model", "gemini"))
        verdict = raw.get("verdict") if raw.get("verdict") in ("credible", "uncertain", "doubtful") else "uncertain"
        try:
            adjust = max(-0.15, min(0.15, float(raw.get("adjust", 0))))
        except (TypeError, ValueError):
            adjust = 0.0
        return {"verdict": verdict, "adjust": adjust, "note": str(raw.get("note") or "")[:200], "model": used}

    async def _optional_llm_check(self, transcript: str, heuristic_score: float) -> str | None:
        assert self.openrouter_api_key is not None
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://openrouter.ai/api/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {self.openrouter_api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": self.openrouter_model,
                        "max_tokens": 120,
                        "temperature": 0.1,
                        "messages": [
                            {
                                "role": "system",
                                "content": "You audit emergency call transcripts (Urdu/English) in 1 concise sentence for credibility and contradictions.",
                            },
                            {
                                "role": "user",
                                "content": f"Transcript: {transcript}\nHeuristic score: {heuristic_score}",
                            },
                        ],
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                content = data["choices"][0]["message"]["content"].strip()
                return f"LLM audit: {content}" if content else None
        except Exception:
            return None


class VerificationClient:
    """Calls Zaryab's verification endpoint when configured, or local compatible agent."""

    def __init__(
        self,
        agent_url: str | None = None,
        threshold: float = 0.65,
        timeout_seconds: float = 12.0,
        openrouter_api_key: str | None = None,
        openrouter_model: str = "openrouter/free",
    ) -> None:
        self.agent_url = agent_url.strip() if agent_url else None
        self.threshold = threshold
        self.timeout_seconds = timeout_seconds
        self.local_agent = LocalVerificationAgent(
            threshold=threshold,
            openrouter_api_key=openrouter_api_key,
            openrouter_model=openrouter_model,
        )

    async def verify(self, req: VerificationRequest) -> VerificationResponse:
        if not self.agent_url:
            return await self.local_agent.verify(req)

        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.post(
                    self.agent_url,
                    json=req.model_dump(mode="json"),
                    headers={"Content-Type": "application/json"},
                )
                resp.raise_for_status()
                payload: dict[str, Any] = resp.json()
        except Exception as exc:
            # Strict requirement: never pretend an incident passed if Zaryab's agent fails or isn't ready.
            raise VerificationAgentError(
                f"Verification agent at {self.agent_url} failed or is unreachable: {exc}"
            ) from exc

        try:
            parsed = VerificationResponse.model_validate(payload)
            if not parsed.agent_source:
                parsed.agent_source = self.agent_url
            return parsed
        except Exception as exc:
            raise VerificationAgentError(
                f"Invalid response schema from verification agent: {json.dumps(payload)[:200]}"
            ) from exc
