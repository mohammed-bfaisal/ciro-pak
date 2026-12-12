#!/usr/bin/env python3
"""Generates src/ops/offlineShift.json, the bundled OFFLINE DEMO shift (T-09, FR-MODE-005).

The calls, people and incidents are scripted and fictional. The map places are real Karachi areas.
Every event is validated against backend/orchestrator/schemas/ops_event.json before writing.
Run  python scripts/gen_offline_shift.py   (add --check to fail when the file is stale).
"""
import json
import pathlib
import sys

import jsonschema

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = json.loads((ROOT / "backend/orchestrator/schemas/ops_event.json").read_text())
OUT = ROOT / "src/ops/offlineShift.json"
BASE = "2026-01-01T09:00:00Z"  # fixed so the output is reproducible


def iso(sec: int) -> str:
    h, rem = divmod(9 * 3600 + sec, 3600)
    m, s = divmod(rem, 60)
    return f"2026-01-01T{h:02d}:{m:02d}:{s:02d}Z"


def pt(lat, lon):
    return {"lat": lat, "lon": lon}


def inc(i, typ, status, lat, lon, addr, sev, cred, t, sigs, asg=(), ver=(), ext=None):
    d = {"id": i, "type": typ, "status": status, "location": pt(lat, lon), "location_confidence": 0.85,
            "address_text": addr, "severity": sev, "credibility": cred, "signal_ids": list(sigs),
            "assignment_ids": list(asg), "verdict_ids": list(ver), "created_at": iso(t)}
    if ext:
        d["extracted"] = ext
    return d


ROUTES = {
    # [lon, lat] polylines. The unit positions in the shift lie on these lines.
    "a1": [[67.0400, 24.8560], [67.0480, 24.8600], [67.0560, 24.8660], [67.0585, 24.8695], [67.0605, 24.8720], [67.0612, 24.8731]],
    "a2": [[67.0150, 24.8520], [67.0180, 24.8570], [67.0192, 24.8592], [67.0198, 24.8603], [67.0200, 24.8607]],
}


def asg(i, unit, incident, eta, t):
    a = {"id": i, "unit_id": unit, "incident_id": incident, "eta_s": eta, "created_by": "operator", "confirmed_at": iso(t)}
    if i in ROUTES:
        a["route_geojson"] = {"type": "LineString", "coordinates": ROUTES[i]}
    return a


E = []  # (t_seconds, type, fields)
def ev(t, type_, **f):
    E.append((t, type_, f))

ev(0, "shift.started", shift={"id": "offline-demo", "mode": "training", "city": "karachi", "started_at": iso(0), "speed": 1})
ev(1, "source.health", source="osrm", status="ok")
ev(1, "source.health", source="whisper", status="ok")
FLEET = [
    ("amb-3", "ambulance", "Ambulance 3", 24.8560, 67.0400), ("amb-1", "ambulance", "Ambulance 1", 24.8880, 67.0720),
    ("fire-1", "fire_truck", "Fire truck 1", 24.8520, 67.0150), ("fire-2", "fire_truck", "Fire truck 2", 24.9000, 67.0300),
    ("pol-2", "police_unit", "Police 2", 24.8650, 67.0450), ("pol-4", "police_unit", "Police 4", 24.8400, 67.0050),
    ("res-1", "rescue_team", "Rescue 1", 24.8700, 67.0100), ("med-1", "medical_outreach", "Outreach 1", 24.8300, 67.0500),
]
for uid, typ, name, la, lo in FLEET:
    ev(3, "unit.updated", unit={"id": uid, "type": typ, "callsign": name, "status": "available", "position": pt(la, lo), "heading": 0.0})
ev(2, "pressure.updated", value=12.0, trend=0)
ev(2, "brief.updated", brief={"sentences": ["The shift has just started and the city is quiet.", "All 8 demo units are available.", "No active incidents."], "generated_by": "scripted demo"})

# Call 1, road accident at Tariq Road
ev(8, "call.received", call={"id": "c1", "from_masked": "0300 *** 4417", "started_at": iso(8), "language_hint": "ur"})
ev(10, "call.transcript.partial", callId="c1", text="Tariq Road par gaari")
ev(12, "call.transcript.partial", callId="c1", text="Tariq Road par gaari ka accident hua hai, do log zakhmi")
ev(15, "call.transcript.final", callId="c1", text="Tariq Road par gaari ka accident hua hai, do log zakhmi hain, bike wala neeche gira hua hai", lang="ur")
ev(16, "incident.created", incident=inc("i1", "road_accident", "new", 24.8731, 67.0612, "Tariq Road, near Bahadurabad", "high", 82.0, 16, ["c1"], ext={"type": {"value": "Road accident", "confidence": 0.93}, "location": {"value": "Tariq Road, near Bahadurabad", "confidence": 0.85}, "injured": {"value": "Two people", "confidence": 0.62}, "hazards": {"value": "Not mentioned", "confidence": 0.3}}))
ev(17, "suggestion.created", suggestion={"id": "g1", "kind": "dispatch", "payload": {"incident_id": "i1", "unit_id": "amb-3"}, "reason": "Ambulance 3 is 2.1 km away and free. Police 2 is the second choice.", "confidence": 0.78, "status": "open"})
ev(19, "suggestion.resolved", suggestion={"id": "g1", "kind": "dispatch", "payload": {"incident_id": "i1", "unit_id": "amb-3"}, "reason": "Accepted by the operator.", "confidence": 0.78, "status": "accepted"})
ev(19, "assignment.created", assignment=asg("a1", "amb-3", "i1", 300, 19))
ev(19, "incident.updated", incident=inc("i1", "road_accident", "dispatched", 24.8731, 67.0612, "Tariq Road, near Bahadurabad", "high", 82.0, 16, ["c1"], ["a1"]))
for k, (t, lat, lon) in enumerate([(22, 24.8660, 67.0560), (30, 24.8695, 67.0585), (38, 24.8720, 67.0605)]):
    ev(t, "unit.updated", unit={"id": "amb-3", "status": "en_route", "position": pt(lat, lon), "heading": 40.0, "assignment_id": "a1"})
ev(42, "pressure.updated", value=31.0, trend=1)

# Call 2, fire at Saddar with a camera verdict
ev(40, "call.received", call={"id": "c2", "from_masked": "0321 *** 9082", "started_at": iso(40), "language_hint": "ur"})
ev(42, "call.transcript.partial", callId="c2", text="Saddar mein Zainab Market")
ev(43, "call.transcript.partial", callId="c2", text="Saddar mein Zainab Market ke paas dukaan mein aag lagi hai")
ev(44, "call.transcript.final", callId="c2", text="Saddar mein Zainab Market ke paas dukaan mein aag lagi hai, dhuan bahut hai", lang="ur")
ev(45, "incident.created", incident=inc("i2", "fire", "new", 24.8607, 67.0200, "Zainab Market, Saddar", "critical", 74.0, 45, ["c2"], ext={"type": {"value": "Fire", "confidence": 0.95}, "location": {"value": "Zainab Market, Saddar", "confidence": 0.8}, "injured": {"value": "Not mentioned", "confidence": 0.3}, "hazards": {"value": "Heavy smoke, crowd outside", "confidence": 0.7}}))
ev(46, "verdict.pending", verdict={"id": "v1", "camera_id": "cam-saddar-1", "incident_id": "i2", "detections": [], "labels": [], "method": "demo", "created_at": iso(46)})
ev(47, "suggestion.created", suggestion={"id": "g2", "kind": "dispatch", "payload": {"incident_id": "i2", "unit_id": "fire-1"}, "reason": "Fire truck 1 is the closest at 1.4 km. A second truck is advised for a critical fire.", "confidence": 0.81, "status": "open"})
ev(52, "verdict.ready", verdict={"id": "v1", "camera_id": "cam-saddar-1", "incident_id": "i2", "frame_ref": "demo-frame-1", "detections": [{"label": "smoke", "confidence": 0.71, "box": [0.32, 0.1, 0.7, 0.55]}], "labels": ["smoke"], "confidence": 0.71, "method": "demo scripted verdict", "created_at": iso(52)})
ev(53, "incident.updated", incident=inc("i2", "fire", "new", 24.8607, 67.0200, "Zainab Market, Saddar", "critical", 91.0, 45, ["c2"], (), ["v1"]))
ev(55, "suggestion.resolved", suggestion={"id": "g2", "kind": "dispatch", "payload": {"incident_id": "i2", "unit_id": "fire-1"}, "reason": "Accepted by the operator.", "confidence": 0.81, "status": "accepted"})
ev(55, "assignment.created", assignment=asg("a2", "fire-1", "i2", 220, 55))
ev(55, "incident.updated", incident=inc("i2", "fire", "dispatched", 24.8607, 67.0200, "Zainab Market, Saddar", "critical", 91.0, 45, ["c2"], ["a2"], ["v1"]))
for t, lat, lon in [(58, 24.8570, 67.0180), (66, 24.8592, 67.0192), (74, 24.8603, 67.0198)]:
    ev(t, "unit.updated", unit={"id": "fire-1", "status": "en_route", "position": pt(lat, lon), "heading": 100.0, "assignment_id": "a2"})
ev(60, "pressure.updated", value=52.0, trend=1)
ev(60, "brief.updated", brief={"sentences": ["Two incidents are active, a road accident on Tariq Road and a critical fire in Saddar.", "A camera near Saddar sees smoke, which supports the caller.", "Ambulance 3 and Fire truck 1 are both en route."], "generated_by": "scripted demo"})

# Call 3, a duplicate of the fire, merged
ev(70, "call.received", call={"id": "c3", "from_masked": "0333 *** 1120", "started_at": iso(70), "language_hint": "en"})
ev(73, "call.transcript.final", callId="c3", text="There is a big fire near Zainab Market, people are running out", lang="en")
ev(74, "suggestion.created", suggestion={"id": "g3", "kind": "merge", "payload": {"incident_id": "i2", "signal_id": "c3"}, "reason": "Same street and the same type within 40 seconds. This looks like the Zainab Market fire.", "confidence": 0.9, "status": "open"})
ev(76, "suggestion.resolved", suggestion={"id": "g3", "kind": "merge", "payload": {"incident_id": "i2", "signal_id": "c3"}, "reason": "Accepted by the operator.", "confidence": 0.9, "status": "accepted"})
ev(76, "incident.updated", incident=inc("i2", "fire", "dispatched", 24.8607, 67.0200, "Zainab Market, Saddar", "critical", 95.0, 45, ["c2", "c3"], ["a2"], ["v1"]))

# Arrivals and close
ev(80, "unit.updated", unit={"id": "amb-3", "status": "on_scene", "position": pt(24.8731, 67.0612), "assignment_id": "a1"})
ev(86, "unit.updated", unit={"id": "fire-1", "status": "on_scene", "position": pt(24.8607, 67.0200), "assignment_id": "a2"})
ev(88, "pressure.updated", value=44.0, trend=-1)
ev(95, "assignment.cleared", assignment=asg("a1", "amb-3", "i1", 0, 95))
ev(95, "incident.updated", incident=inc("i1", "road_accident", "resolved", 24.8731, 67.0612, "Tariq Road, near Bahadurabad", "high", 82.0, 16, ["c1"], ["a1"]))
ev(95, "unit.updated", unit={"id": "amb-3", "status": "returning", "position": pt(24.8731, 67.0612)})
ev(100, "source.health", source="osrm", status="degraded")
ev(110, "pressure.updated", value=28.0, trend=-1)
ev(120, "shift.ended", report={"shift_id": "offline-demo", "incidents_total": 2, "median_pickup_to_dispatch_s": 3.0, "score": 78.0})


def build():
    validator = jsonschema.Draft7Validator(SCHEMA)
    out = []
    for seq, (t, type_, f) in enumerate(sorted(E, key=lambda x: x[0])):
        event = {"seq": seq, "at": iso(t), "type": type_, **f}
        validator.validate(event)
        out.append({"t": t, "event": event})
    return json.dumps({"name": "offline-demo", "label": "OFFLINE DEMO", "duration_s": out[-1]["t"], "events": out}, indent=1) + "\n"


if __name__ == "__main__":
    text = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit("offlineShift.json is stale. Run python scripts/gen_offline_shift.py")
        print("offlineShift.json is up to date")
    else:
        OUT.write_text(text)
        print("wrote", OUT, len(text.splitlines()), "lines")
