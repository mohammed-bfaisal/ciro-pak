"""Credibility F-02, priority F-01 and urgency F-08 (spec 10.1 and 10.2, task T-29). Pure functions.

Every score comes with plain language reasons so the Overview tab can show why (T-29).
"""
from __future__ import annotations

from dataclasses import dataclass

# Reliability r_i by signal kind. Starting priors from the spec, review once real data exists.
RELIABILITY = {
    "call_first": 0.50,
    "call_other": 0.40,
    "camera_match": 0.80,
    "field_report": 0.90,
    "social": 0.20,
    "weather": 0.30,
}
# Penalty q_j by contradiction kind.
PENALTY = {
    "camera_sees_nothing": 0.15,
    "operator_no_match": 0.30,
    "caller_recants": 0.40,
}
LABEL = {
    "call_first": "a first caller",
    "call_other": "another caller on a different number",
    "camera_match": "a camera that sees the same thing",
    "field_report": "a report from a unit on scene",
    "social": "a social post",
    "weather": "a weather reading that fits",
    "camera_sees_nothing": "a camera with a clear view sees nothing",
    "operator_no_match": "the operator marked it as not matching",
    "caller_recants": "the caller took it back",
}
W_S, W_C, W_U = 0.55, 0.20, 0.25
DEADLINE_S = ((85, 240), (65, 480), (40, 900), (0, 1800))  # (min severity score, seconds)


@dataclass(frozen=True)
class Credibility:
    score: float
    reasons: tuple[str, ...]


def credibility(signals: list[str], contradictions: list[str] | None = None) -> Credibility:
    """F-02. C = 100 * max(0, 1 - prod(1 - r_i) - sum(q_j))."""
    prod = 1.0
    reasons: list[str] = []
    for s in signals:
        r = RELIABILITY[s]
        prod *= 1 - r
        reasons.append(f"+ {LABEL[s]} ({round(r * 100)} points of trust)")
    pen = 0.0
    for c in contradictions or []:
        pen += PENALTY[c]
        reasons.append(f"- {LABEL[c]} (takes off {round(PENALTY[c] * 100)})")
    score = 100.0 * max(0.0, 1.0 - prod - pen) if signals else 0.0
    return Credibility(round(score, 1), tuple(reasons))


def deadline_seconds(severity_score: float) -> int:
    for floor, secs in DEADLINE_S:
        if severity_score >= floor:
            return secs
    return DEADLINE_S[-1][1]


def urgency(wait_s: float, severity_score: float) -> float:
    """F-08. U = 100 * min(1, wait / deadline)."""
    return 100.0 * min(1.0, max(0.0, wait_s) / deadline_seconds(severity_score))


def priority(severity_score: float, credibility_score: float, wait_s: float) -> float:
    """F-01. P = 0.55 S + 0.20 C + 0.25 U, clamped to 0..100."""
    p = W_S * severity_score + W_C * credibility_score + W_U * urgency(wait_s, severity_score)
    return round(min(100.0, max(0.0, p)), 1)
