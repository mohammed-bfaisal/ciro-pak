"""AG-6 dispatch optimizer (spec 10.4, task T-25).

Pure. The same input always gives the same output, nothing here reads a clock, a network or a random source.
It only suggests. An Assignment is created by an operator click, never here (agent rule 4).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from .weights import load as _weights

THETA_S = float(_weights()["preempt_theta_s"])          # F-04 penalty so a preempt must be clearly worth it
NO_UNIT_ETA_S = 1800.0   # stand-in wait when nobody could come, used inside F-04 only
FREE = {"available", "returning"}

# Primary unit, secondary units, and counts for low, high or critical (ASSUMPTION priors from spec 5.2, review in T-27).
NEEDS: dict[str, tuple[str, tuple[str, ...], tuple[int, int, int]]] = {
    "fire": ("fire_truck", ("ambulance", "police_unit"), (1, 2, 4)),
    "flood": ("rescue_team", ("water_tanker", "police_unit"), (1, 2, 3)),
    "road_accident": ("ambulance", ("police_unit", "rescue_team"), (1, 2, 3)),
    "medical": ("ambulance", (), (1, 1, 2)),
    "heat_emergency": ("medical_outreach", ("ambulance", "water_tanker"), (1, 2, 3)),
    "building_collapse": ("rescue_team", ("fire_truck", "ambulance"), (2, 3, 5)),
    "power_outage": ("rescue_team", ("fire_truck",), (1, 1, 2)),
    "crowd_unrest": ("police_unit", ("ambulance", "medical_outreach"), (1, 2, 4)),
    "disease_cluster": ("medical_outreach", ("ambulance",), (1, 1, 2)),
    "unknown": ("rescue_team", ("police_unit",), (1, 1, 2)),
}


@dataclass(frozen=True)
class Inc:
    id: str
    type: str
    priority: float            # 0 to 100
    severity: str = "medium"
    label: str = ""
    assigned: tuple[tuple[str, str], ...] = ()   # (unit_id, unit_type) already sent here


@dataclass(frozen=True)
class Unit:
    id: str
    type: str
    status: str = "available"
    callsign: str = ""
    job: str | None = None     # incident id when busy


@dataclass(frozen=True)
class Suggestion:
    kind: str                  # "dispatch" or "preempt"
    incident_id: str
    unit_id: str
    eta_s: float
    reason: str
    gain: float | None = None
    from_incident_id: str | None = None


EtaFn = Callable[[str, str], float]   # (unit_id, incident_id) -> seconds


def needed_types(inc: Inc) -> list[str]:
    primary, secondary, counts = NEEDS.get(inc.type, NEEDS["unknown"])
    total = counts[0] if inc.severity == "low" else counts[2] if inc.severity == "critical" else counts[1]
    cycle = list(secondary) or [primary]
    wanted = [primary] + [cycle[(i - 1) % len(cycle)] for i in range(1, total)]
    for _uid, t in inc.assigned:          # units already sent fill their slot
        if t in wanted:
            wanted.remove(t)
    return wanted


def gain(p_i: float, e_without: float, e_with: float, p_j: float, e_j_replace: float, theta: float = THETA_S) -> float:
    """F-04."""
    return (p_i / 100.0) * (e_without - e_with) - (p_j / 100.0) * e_j_replace - theta


def _mins(s: float) -> str:
    m = round(s / 60)
    return f"{m} min" if m != 1 else "1 min"


def plan(incidents: list[Inc], units: list[Unit], eta: EtaFn) -> list[Suggestion]:
    by_id = {i.id: i for i in incidents}
    free = {u.id: u for u in units if u.status in FREE}
    busy = [u for u in units if u.status not in FREE and u.job in by_id]
    used: set[str] = set()
    out: list[Suggestion] = []
    order = sorted(incidents, key=lambda i: (-i.priority, i.id))

    for inc in order:
        for need in needed_types(inc):
            cands = sorted((u for u in free.values() if u.type == need and u.id not in used), key=lambda u: (eta(u.id, inc.id), u.id))
            if cands:
                u = cands[0]
                used.add(u.id)
                e = eta(u.id, inc.id)
                out.append(Suggestion("dispatch", inc.id, u.id, e, f"{u.callsign or u.id} is the closest free {need.replace('_', ' ')}, {_mins(e)} away."))
                continue
            # No free unit of this type. Look for a preempt (step 3).
            best: tuple[float, Unit, Inc, float, float] | None = None
            for u in sorted(busy, key=lambda b: b.id):
                if u.type != need or u.id in used:
                    continue
                other = by_id[u.job]  # type: ignore[index]
                if other.priority >= inc.priority:
                    continue          # only ever take from a lower priority incident
                e_with = eta(u.id, inc.id)
                e_without = NO_UNIT_ETA_S
                repl = sorted((f for f in free.values() if f.type == need and f.id not in used), key=lambda f: (eta(f.id, other.id), f.id))
                e_repl = eta(repl[0].id, other.id) if repl else NO_UNIT_ETA_S
                g = gain(inc.priority, e_without, e_with, other.priority, e_repl)
                if g > 0 and (best is None or g > best[0]):
                    best = (g, u, other, e_with, e_repl)
            if best:
                g, u, other, e_with, e_repl = best
                used.add(u.id)
                sooner = NO_UNIT_ETA_S - e_with
                out.append(Suggestion(
                    "preempt", inc.id, u.id, e_with,
                    f"Pull {u.callsign or u.id} from {other.label or other.id} to {inc.label or inc.id}. "
                    f"{inc.label or inc.id} gets help {_mins(sooner)} sooner. {other.label or other.id} waits about {_mins(e_repl)} for a replacement.",
                    gain=g, from_incident_id=other.id,
                ))
    return out
