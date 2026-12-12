"""Maps the existing PipelineWsEvent stream onto OpsEvents (T-06).

This is a bridge. The pipeline keeps its own events until M2 replaces them, and every
change the console needs is also published on /ws/ops through here.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .models import IncidentRecord, PipelineWsEvent, ResourceRecord
from .ops_bus import OpsBus
from .services import scoring

CRISIS_TO_TYPE = {
    "fire": "fire", "flood": "flood", "accident": "road_accident", "heatwave": "heat_emergency",
    "infrastructure": "building_collapse", "protest": "crowd_unrest", "medical": "medical",
    "unknown": "unknown",
}
STATUS_MAP = {
    "incoming_call": "new", "recording": "new", "transcribing": "new", "verifying": "new",
    "pending_verification": "new", "awaiting_approval": "triaged", "responding": "dispatched",
    "resolved": "resolved", "flagged_rejected": "dismissed", "failed": "dismissed",
}
# Severity label to the 0..100 score F-01 expects. ASSUMPTION, review with config_weights.yaml.
SEVERITY_SCORE = {"low": 25.0, "medium": 50.0, "high": 75.0, "critical": 90.0}
UNIT_STATUS = {"available": "available", "dispatched": "en_route", "en_route": "en_route",
               "on_scene": "on_scene", "returning": "returning"}


def to_incident(inc: IncidentRecord, now: datetime | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": inc.incident_id,
        "type": CRISIS_TO_TYPE.get(inc.crisis_type, "unknown"),
        "status": STATUS_MAP.get(inc.status, "new"),
        "location": {"lat": inc.location.lat, "lon": inc.location.lng},
        "address_text": inc.location.label,
        "severity": inc.severity,
        "signal_ids": [inc.call_id],
        "assignment_ids": [],
        "verdict_ids": [],
        "created_at": inc.trace[0].timestamp if inc.trace else "",
    }
    if inc.verification_score is not None:
        out["credibility"] = round(inc.verification_score * 100, 1)
    if not out["created_at"]:
        out["created_at"] = "1970-01-01T00:00:00Z"
    _add_priority(out, inc.severity, now)
    return out


def _add_priority(out: dict[str, Any], severity: str, now: datetime | None) -> None:
    """F-01 priority and the dispatch deadline (F-08), computed server side so every client agrees."""
    score = SEVERITY_SCORE.get(severity, 50.0)
    try:
        created = datetime.fromisoformat(str(out["created_at"]).replace("Z", "+00:00"))
    except ValueError:
        return
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    wait = max(0.0, ((now or created) - created).total_seconds())
    cred = float(out.get("credibility", 50.0))
    out["priority"] = scoring.priority(score, cred, wait)
    out["deadline_at"] = (created + timedelta(seconds=scoring.deadline_seconds(score))).strftime("%Y-%m-%dT%H:%M:%SZ")


def to_unit(res: ResourceRecord) -> dict[str, Any]:
    pos = res.current_position
    out: dict[str, Any] = {
        "id": res.id,
        "status": UNIT_STATUS.get(res.status, "available"),
        "position": {"lat": pos.lat, "lon": pos.lng},
    }
    if res.assigned_incident_id:
        out["assignment_id"] = f"{res.id}:{res.assigned_incident_id}"
    return out


class OpsAdapter:
    def __init__(self, bus: OpsBus, shift: str = "live") -> None:
        self.bus = bus
        self.shift = shift
        self._seen_incidents: set[str] = set()
        self._shift_started = False

    async def _ensure_shift(self) -> None:
        if self._shift_started:
            return
        self._shift_started = True
        await self.bus.emit(self.shift, "shift.started", shift={
            "id": self.shift, "mode": "live", "city": "karachi",
            "started_at": "1970-01-01T00:00:00Z", "speed": 1,
        })

    async def handle(self, event: PipelineWsEvent) -> None:
        if event.type in {"snapshot", "pong"}:
            return
        await self._ensure_shift()
        inc = event.incident
        if inc is not None:
            if inc.incident_id not in self._seen_incidents:
                self._seen_incidents.add(inc.incident_id)
                await self.bus.emit(self.shift, "call.received", call={
                    "id": inc.call_id, "started_at": inc.trace[0].timestamp if inc.trace else event.timestamp,
                })
                await self.bus.emit(self.shift, "incident.created", incident=to_incident(inc))
            else:
                await self.bus.emit(self.shift, "incident.updated", incident=to_incident(inc))
            if event.stage == "transcription_completed" and inc.transcript:
                await self.bus.emit(self.shift, "call.transcript.final", callId=inc.call_id,
                                    text=inc.transcript, lang=inc.language or "unknown")
        if event.resource is not None:
            await self.bus.emit(self.shift, "unit.updated", unit=to_unit(event.resource))
