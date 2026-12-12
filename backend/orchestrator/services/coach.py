"""AG-9 coach (spec 6.1, T-42). Three coaching lines from a finished shift log.

The model is injected so tests need no network. Output must be exactly three short lines, and any number in a line must
appear in the shift summary. Invalid output is retried once, then the rule coach answers (spec 6.2 rule 1).
"""
from __future__ import annotations

import re
from typing import Callable


def _nums(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:\.\d+)?", text))


def rule_coach(summary: dict) -> dict:
    lines: list[str] = []
    late, unsent, rej, acc = summary.get("late", 0), summary.get("unsent", 0), summary.get("ai_rejected", 0), summary.get("ai_accepted", 0)
    if late:
        lines.append(f"{late} incident{'s' if late != 1 else ''} got a first unit after the deadline. Start with the card whose ring is closest to empty.")
    if unsent:
        lines.append(f"{unsent} incident{'s' if unsent != 1 else ''} never got a unit. Check the queue before the shift ends.")
    if acc + rej:
        lines.append("You overrode most suggestions. Read the reason line before rejecting." if rej > acc else "You took most suggestions. Keep reading the reason line, you decide.")
    for filler in ("Dispatch first, refine after. A late perfect answer scores less than an early good one.",
                   "Press D to accept the top suggestion when you agree.",
                   "Watch the pressure number. When it climbs, send the primary unit and move on."):
        if len(lines) >= 3:
            break
        lines.append(filler)
    return {"lines": lines[:3], "generated_by": "rules"}


def valid(out: dict, summary: dict) -> bool:
    lines = out.get("lines")
    if not isinstance(lines, list) or len(lines) != 3 or not all(isinstance(x, str) and 0 < len(x) <= 240 for x in lines):
        return False
    allowed = {str(v) for v in summary.values() if isinstance(v, (int, float))} | {f"{v:g}" for v in summary.values() if isinstance(v, float)}
    return _nums(" ".join(lines)) <= allowed


def coach(summary: dict, llm: Callable[[dict], dict] | None = None) -> dict:
    if llm:
        for _ in range(2):
            try:
                cand = llm(summary)
            except Exception:
                continue
            if valid(cand, summary):
                return {"lines": cand["lines"], "generated_by": cand.get("generated_by", "llm")}
    return rule_coach(summary)
