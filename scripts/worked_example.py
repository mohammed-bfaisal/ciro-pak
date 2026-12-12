#!/usr/bin/env python3
"""Worked example from spec appendix 21.3, computed with the real formulas (T-40, AT-15).

Run `python3 scripts/worked_example.py` for the table. The backend test pins every number.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from orchestrator.services import scoring  # noqa: E402
from orchestrator.services.correlator import match_score  # noqa: E402
from orchestrator.services.optimizer import gain  # noqa: E402


def compute() -> dict:
    flood_c = scoring.credibility(["call_first", "call_other", "camera_match"]).score
    heat_c = scoring.credibility(["call_first", "weather"]).score
    flood_u = scoring.urgency(120, 91)
    heat_u = scoring.urgency(60, 52)
    # Unrounded priorities feed F-04 and F-09, as the appendix does.
    flood_p = scoring.W_S * 91 + scoring.W_C * flood_c + scoring.W_U * flood_u
    heat_p = scoring.W_S * 52 + scoring.W_C * heat_c + scoring.W_U * heat_u
    deadline = scoring.deadline_seconds(91)
    return {
        "flood": {"credibility": flood_c, "urgency": round(flood_u, 1), "priority": scoring.priority(91, flood_c, 120)},
        "heat": {"credibility": heat_c, "urgency": round(heat_u, 1), "priority": scoring.priority(52, heat_c, 60)},
        "merge_m": round(match_score(250, 3), 3),
        "preempt_gain": round(gain(flood_p, 660, 300, heat_p, 180), 1),
        "pressure": scoring.pressure(unmet=2, required=5, mean_priority=62.3, busy=9, fleet=24),
        "training_score": round(flood_p / 100 * 100 * max(0.0, 1 - 150 / (2 * deadline)) * 1.0, 1),
    }


if __name__ == "__main__":
    r = compute()
    print("Flood, Lyari", r["flood"])
    print("Heat, DHA", r["heat"])
    for k in ("merge_m", "preempt_gain", "pressure", "training_score"):
        print(k, r[k])
