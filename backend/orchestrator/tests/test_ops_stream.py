"""T-06 tests. The bus numbers and validates events, replays by seq, and the adapter bridges the pipeline."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from orchestrator.app import create_app
from orchestrator.config import OrchestratorSettings
from orchestrator.models import GeoPoint, IncidentRecord, PipelineWsEvent, ResourceRecord, TraceEvent
from orchestrator.ops_adapter import OpsAdapter
from orchestrator.ops_bus import OpsBus

TS = "2026-12-11T10:00:00Z"


def _incident(**kw) -> IncidentRecord:
    base = dict(incident_id="inc-1", call_id="call-1", location=GeoPoint(lat=24.86, lng=67.0, label="Saddar"),
                crisis_type="accident", severity="high", status="verifying")
    base.update(kw)
    inc = IncidentRecord(**base)
    inc.trace.append(TraceEvent(id="t1", incident_id="inc-1", call_id="call-1", stage="call_connected",
                                status="completed", timestamp=TS, title="t", summary="s"))
    return inc


def test_sequence_numbers_are_contiguous_per_shift():
    bus = OpsBus(validate=True)

    async def go():
        for i in range(3):
            await bus.emit("a", "pressure.updated", value=i, trend=0)
        await bus.emit("b", "pressure.updated", value=9, trend=1)

    asyncio.run(go())
    assert [e["seq"] for e in bus.since("a")] == [0, 1, 2]
    assert [e["seq"] for e in bus.since("b")] == [0]


def test_since_returns_only_missed_events():
    bus = OpsBus()

    async def go():
        for i in range(5):
            await bus.emit("a", "pressure.updated", value=i, trend=0)

    asyncio.run(go())
    assert [e["seq"] for e in bus.since("a", 2)] == [3, 4]
    assert bus.since("a", 4) == []


def test_invalid_event_is_rejected_not_dropped():
    import jsonschema

    bus = OpsBus(validate=True)
    with pytest.raises(jsonschema.ValidationError):
        asyncio.run(bus.emit("a", "pressure.updated", value=500, trend=0))
    assert bus.since("a") == []


def test_adapter_maps_pipeline_events_to_valid_ops_events():
    bus = OpsBus(validate=True)
    ad = OpsAdapter(bus)

    async def go():
        await ad.handle(PipelineWsEvent(type="snapshot"))  # ignored
        await ad.handle(PipelineWsEvent(type="stage_event", stage="call_connected", incident=_incident()))
        inc = _incident(transcript="aag lag gayi", language="ur", status="pending_verification")
        await ad.handle(PipelineWsEvent(type="stage_event", stage="transcription_completed", incident=inc))
        res = ResourceRecord(id="r1", city="karachi", type="ambulance", label="A1", status="dispatched",
                             location=GeoPoint(lat=1, lng=2, label="s"), current_position=GeoPoint(lat=1.5, lng=2.5, label="p"),
                             assigned_incident_id="inc-1")
        await ad.handle(PipelineWsEvent(type="resource_update", resource=res))

    asyncio.run(go())
    types = [e["type"] for e in bus.since("live")]
    assert types == ["shift.started", "call.received", "incident.created", "incident.updated", "call.transcript.final", "unit.updated"]
    created = bus.since("live")[2]["incident"]
    assert created["type"] == "road_accident" and created["location"] == {"lat": 24.86, "lon": 67.0}
    unit = bus.since("live")[-1]["unit"]
    assert unit["status"] == "en_route" and unit["position"] == {"lat": 1.5, "lon": 2.5}


@pytest.fixture
def client(tmp_path):
    cfg = OrchestratorSettings(db_path=tmp_path / "t.db", storage_dir=tmp_path / "s")
    app = create_app(cfg)
    with TestClient(app) as c:
        yield c, app


def test_ws_ops_replays_from_since_and_rest_matches(client):
    c, app = client
    bus: OpsBus = app.state.ops_bus
    asyncio.run(bus.emit("live", "pressure.updated", value=10, trend=0))
    asyncio.run(bus.emit("live", "pressure.updated", value=20, trend=1))
    asyncio.run(bus.emit("live", "pressure.updated", value=30, trend=1))
    with c.websocket_connect("/ws/ops?shift=live&since=0") as ws:
        got = [ws.receive_json(), ws.receive_json()]
    assert [e["seq"] for e in got] == [1, 2]
    rest = c.get("/api/shifts/live/events?since=0").json()
    assert [e["seq"] for e in rest["events"]] == [1, 2] and rest["last_seq"] == 2


def test_adapter_adds_priority_and_deadline():
    created = bus_event = None
    bus = OpsBus(validate=True)
    ad = OpsAdapter(bus)
    asyncio.run(ad.handle(PipelineWsEvent(type="stage_event", stage="call_connected", incident=_incident())))
    inc = [e for e in bus.since("live") if e["type"] == "incident.created"][0]["incident"]
    assert 0 <= inc["priority"] <= 100
    assert inc["deadline_at"].endswith("Z") and inc["deadline_at"] > inc["created_at"].replace("+00:00", "Z")[:19]
