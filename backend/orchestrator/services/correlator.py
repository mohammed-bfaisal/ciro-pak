"""Correlator AG-5 and F-03 (spec 10.3, task T-28). Pure.

A new signal is compared with every open incident of a compatible type. If the best match M is at least 0.5 a
merge suggestion is raised, otherwise a new incident is created. The caller creates nothing here.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from .weights import load as _weights

_M = _weights()["merge"]
MAX_DISTANCE_M = float(_M["max_distance_m"])
MAX_GAP_MIN = float(_M["max_gap_min"])
MERGE_AT = float(_M["threshold"])
# Types a caller may mix up on the phone. Everything else must match exactly.
COMPATIBLE = {frozenset({"medical", "road_accident"}), frozenset({"fire", "building_collapse"})}


@dataclass(frozen=True)
class Open:
    id: str
    type: str
    lat: float
    lon: float
    at_s: float          # when the incident or its latest signal arrived, in seconds
    label: str = ""


@dataclass(frozen=True)
class Signal:
    type: str
    lat: float
    lon: float
    at_s: float


@dataclass(frozen=True)
class Verdict:
    action: str                   # "merge" or "new"
    incident_id: str | None = None
    score: float = 0.0
    reason: str = ""


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def compatible(a: str, b: str) -> bool:
    return a == b or frozenset({a, b}) in COMPATIBLE


def match_score(d_m: float, dt_min: float) -> float:
    """F-03. M = 0.6 (1 - d/400) + 0.4 (1 - dt/15), only inside d < 400 m and dt < 15 min."""
    if d_m >= MAX_DISTANCE_M or dt_min >= MAX_GAP_MIN or dt_min < 0:
        return 0.0
    return 0.6 * (1 - d_m / MAX_DISTANCE_M) + 0.4 * (1 - dt_min / MAX_GAP_MIN)


def correlate(signal: Signal, open_incidents: list[Open]) -> Verdict:
    best: tuple[float, Open, float, float] | None = None
    for inc in sorted(open_incidents, key=lambda i: i.id):
        if not compatible(signal.type, inc.type):
            continue
        d = distance_m(signal.lat, signal.lon, inc.lat, inc.lon)
        dt = (signal.at_s - inc.at_s) / 60.0
        m = match_score(d, dt)
        if m > 0 and (best is None or m > best[0]):
            best = (m, inc, d, dt)
    if best and best[0] >= MERGE_AT:
        m, inc, d, dt = best
        where = inc.label or inc.id
        return Verdict("merge", inc.id, round(m, 3), f"Same kind of call {round(d)} m from {where}, {dt:.0f} min later. This looks like the same incident.")
    return Verdict("new", None, round(best[0], 3) if best else 0.0, "Nothing open is close enough in place and time.")
