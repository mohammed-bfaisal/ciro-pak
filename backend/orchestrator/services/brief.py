"""AG-8 situation brief (spec 6.1, 10.5, T-41). Three sentences about the city right now.

Output is validated, retried once, then falls back to a rule written brief. The LLM is injected so tests need no network.
The brief is cached for two minutes by a snapshot fingerprint. A brief may only quote numbers that are in the snapshot.
"""
from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Callable

from .scoring import pressure as pressure_f05

CACHE_S = 120.0
TREND_WINDOW_S = 600.0
TREND_EPS = 2.0


@dataclass(frozen=True)
class Snapshot:
    open_incidents: int
    critical: int
    waiting_for_unit: int
    units_busy: int
    units_total: int
    unmet: int
    required: int
    mean_priority: float
    top_incident: str = ""


def pressure_of(s: Snapshot) -> float:
    return pressure_f05(s.unmet, s.required, s.mean_priority, s.units_busy, s.units_total)


def trend(history: list[tuple[float, float]], now_s: float, value: float) -> int:
    """Arrow for the change over the last 10 minutes. history is (time_s, value) pairs."""
    past = [v for t, v in history if now_s - t >= TREND_WINDOW_S - 60 and now_s - t <= TREND_WINDOW_S + 60]
    if not past:
        return 0
    d = value - past[-1]
    return 1 if d > TREND_EPS else -1 if d < -TREND_EPS else 0


def rule_brief(s: Snapshot) -> dict:
    p = pressure_of(s)
    if s.open_incidents == 0:
        sents = ["Nothing is open right now.", f"{s.units_busy} of {s.units_total} units are busy.", f"City pressure is {p:g}."]
    else:
        first = f"{s.open_incidents} incident{'s' if s.open_incidents != 1 else ''} open, {s.critical} critical."
        second = (f"{s.waiting_for_unit} still waiting for a first unit." if s.waiting_for_unit else "Every open incident has a unit on the way.")
        if s.top_incident:
            second += f" Most urgent is {s.top_incident}."
        sents = [first, second, f"{s.units_busy} of {s.units_total} units busy, city pressure {p:g}."]
    return {"sentences": sents, "generated_by": "rules"}


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:\.\d+)?", text))


def allowed_numbers(s: Snapshot) -> set[str]:
    vals = [s.open_incidents, s.critical, s.waiting_for_unit, s.units_busy, s.units_total, s.unmet, s.required, pressure_of(s), round(s.mean_priority)]
    out: set[str] = set()
    for v in vals:
        out.add(f"{v:g}" if isinstance(v, float) else str(v))
    return out


def valid(brief: dict, s: Snapshot) -> bool:
    sents = brief.get("sentences")
    if not isinstance(sents, list) or len(sents) != 3 or not all(isinstance(x, str) and 0 < len(x) <= 220 for x in sents):
        return False
    return _numbers(" ".join(sents)) <= allowed_numbers(s) | _numbers(s.top_incident)


class BriefService:
    def __init__(self, llm: Callable[[Snapshot], dict] | None = None, clock: Callable[[], float] = time.monotonic) -> None:
        self.llm, self.clock = llm, clock
        self._cache: tuple[Snapshot, float, dict] | None = None

    def get(self, s: Snapshot) -> dict:
        now = self.clock()
        if self._cache and self._cache[0] == s and now - self._cache[1] < CACHE_S:
            return self._cache[2]
        out: dict | None = None
        if self.llm:
            for _ in range(2):                      # rule 1 of 6.2, retry once
                try:
                    cand = self.llm(s)
                except Exception:
                    continue
                if valid(cand, s):
                    out = {"sentences": cand["sentences"], "generated_by": cand.get("generated_by", "llm")}
                    break
        out = out or rule_brief(s)
        self._cache = (s, now, out)
        return out
