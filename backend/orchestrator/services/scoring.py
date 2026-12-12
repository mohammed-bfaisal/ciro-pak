"""Credibility F-02, priority F-01 and urgency F-08 (spec 10.1 and 10.2, task T-29). Pure functions.

Every score comes with plain language reasons so the Overview tab can show why (T-29).
"""
from __future__ import annotations

from dataclasses import dataclass

from .weights import load as _weights

# Reliability r_i by signal kind. Starting priors from the spec, review once real data exists.
_W = _weights()
_REL = _W["reliability"]
RELIABILITY = {
    "call_first": _REL["call_first"],
    "call_other": _REL["call_other"],
    "camera_match": _REL["camera_match"],
    "field_report": _REL["field"],
    "social": _REL["social"],
    "weather": _REL["sensor"],
}
# Penalty q_j by contradiction kind.
_PEN = _W["contradiction"]
PENALTY = {
    "camera_sees_nothing": _PEN["camera_nothing"],
    "operator_no_match": _PEN["operator_no_match"],
    "caller_recants": _PEN["caller_recants"],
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
W_S, W_C, W_U = _W["priority"]["w_S"], _W["priority"]["w_C"], _W["priority"]["w_U"]
_DL = _W["deadline_min"]
DEADLINE_S = ((85, _DL["critical"] * 60), (65, _DL["high"] * 60), (40, _DL["medium"] * 60), (0, _DL["low"] * 60))  # (min severity score, seconds)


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


def pressure(unmet: int, required: int, mean_priority: float, busy: int, fleet: int) -> float:
    """F-05. Pi = 50 D + 30 Pbar/100 + 20 B. D is unmet over required units, B is the busy share of the fleet."""
    w = _W["pressure"]
    d = unmet / required if required else 0.0
    b = busy / fleet if fleet else 0.0
    return round(w["w_unmet"] * d + w["w_priority"] * mean_priority / 100.0 + w["w_busy"] * b, 1)
