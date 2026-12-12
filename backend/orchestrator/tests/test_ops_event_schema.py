"""T-01 contract test: the OpsEvent schema accepts every event type and rejects malformed ones."""
import json
import pathlib

import jsonschema
import pytest

SCHEMA = json.loads((pathlib.Path(__file__).parent.parent / "schemas" / "ops_event.json").read_text())
VALIDATOR = jsonschema.Draft7Validator(SCHEMA)
AT = "2026-12-11T10:00:00Z"
PT = {"lat": 24.86, "lon": 67.01}
INCIDENT = {"id": "inc1", "type": "fire", "status": "new", "signal_ids": [], "assignment_ids": [], "verdict_ids": [], "created_at": AT}
VERDICT = {"id": "v1", "camera_id": "c1", "detections": [{"label": "person", "confidence": 0.8}], "labels": ["person"], "method": "yolov4-tiny", "created_at": AT}
EXAMPLES = [
    {"type": "shift.started", "shift": {"id": "s1", "mode": "live", "city": "karachi", "started_at": AT, "speed": 1}},
    {"type": "call.received", "call": {"id": "c1", "started_at": AT}},
    {"type": "call.transcript.partial", "callId": "c1", "text": "aag lag gayi"},
    {"type": "call.transcript.final", "callId": "c1", "text": "fire in Saddar", "lang": "ur"},
    {"type": "incident.created", "incident": INCIDENT},
    {"type": "incident.updated", "incident": {**INCIDENT, "location": PT, "severity": "high"}},
    {"type": "suggestion.created", "suggestion": {"id": "g1", "kind": "dispatch", "payload": {}, "reason": "nearest", "confidence": 0.7, "status": "open"}},
    {"type": "suggestion.resolved", "suggestion": {"id": "g1", "kind": "merge", "payload": {}, "reason": "same street", "confidence": 0.6, "status": "accepted"}},
    {"type": "assignment.created", "assignment": {"id": "a1", "unit_id": "u1", "incident_id": "inc1", "eta_s": 240, "created_by": "operator", "confirmed_at": AT}},
    {"type": "assignment.cleared", "assignment": {"id": "a1", "unit_id": "u1", "incident_id": "inc1", "eta_s": 0, "created_by": "suggestion", "confirmed_at": AT}},
    {"type": "unit.updated", "unit": {"id": "u1", "status": "en_route", "position": PT, "heading": 90}},
    {"type": "verdict.pending", "verdict": VERDICT},
    {"type": "verdict.ready", "verdict": VERDICT},
    {"type": "brief.updated", "brief": {"sentences": ["One.", "Two."], "generated_by": "llama"}},
    {"type": "pressure.updated", "value": 46.2, "trend": 1},
    {"type": "source.health", "source": "osrm", "status": "degraded"},
    {"type": "shift.ended", "report": {"shift_id": "s1", "incidents_total": 3}},
]


@pytest.mark.parametrize("ev", EXAMPLES, ids=[e["type"] for e in EXAMPLES])
def test_example_is_valid(ev):
    VALIDATOR.validate({"seq": 1, "at": AT, **ev})


def test_every_event_type_has_an_example():
    declared = set()
    for d in SCHEMA["definitions"].values():
        for part in d.get("allOf", []):
            t = part.get("properties", {}).get("type")
            if t:
                declared.update([t["const"]] if "const" in t else t["enum"])
    assert declared == {e["type"] for e in EXAMPLES}


@pytest.mark.parametrize("bad", [
    {"at": AT, "type": "call.received", "call": {"id": "c1", "started_at": AT}},      # no seq
    {"seq": 1, "at": AT, "type": "made.up"},
    {"seq": 1, "at": AT, "type": "pressure.updated", "value": 140, "trend": 0},
    {"seq": 1, "at": AT, "type": "pressure.updated", "value": 10, "trend": 2},
    {"seq": 1, "at": AT, "type": "incident.created", "incident": {**INCIDENT, "type": "ufo"}},
])
def test_bad_event_rejected(bad):
    with pytest.raises(jsonschema.ValidationError):
        VALIDATOR.validate(bad)
