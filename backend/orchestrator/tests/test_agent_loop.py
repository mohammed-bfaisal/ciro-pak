"""Commander agent loop with a scripted model. No network."""
import asyncio

from orchestrator.services import agent_loop


SNAP = {
    "city": "karachi",
    "incident": {"id": "inc-1", "type": "fire", "severity": "high", "place": "Saddar", "lat": 24.86, "lon": 67.01},
    "planned_needs": ["fire_truck", "ambulance"],
    "units": [
        {"id": "ft-1", "callsign": "FIRE 1", "type": "fire_truck", "status": "available", "lat": 24.87, "lon": 67.02},
        {"id": "ft-2", "callsign": "FIRE 2", "type": "fire_truck", "status": "en_route", "lat": 24.861, "lon": 67.011},
        {"id": "am-1", "callsign": "AMB 1", "type": "ambulance", "status": "available", "lat": 24.85, "lon": 67.0},
    ],
    "open_incidents": [{"id": "inc-2", "type": "medical", "severity": "critical", "lat": 24.862, "lon": 67.012}],
}


def fc(name, **args):
    return {"functionCall": {"name": name, "args": args}}


def scripted(turns):
    seen = []

    async def call(body):
        seen.append(body)
        parts = turns[len(seen) - 1] if len(seen) <= len(turns) else [fc("finish", summary="done")]
        return {"candidates": [{"content": {"role": "model", "parts": parts}}]}
    return call, seen


async def fake_route(fl, fa, tl, ta):
    return {"distanceMeters": 2400, "etaMinutes": 6, "provider": "osrm", "coords": [[fl, fa], [tl, ta]]}


def run(turns, snap=SNAP, **kw):
    call, seen = scripted(turns)

    async def go():
        return [e async for e in agent_loop.respond(snap, call_model=call, route_fn=fake_route, **kw)]
    return asyncio.run(go()), seen


def test_full_loop_dispatches_and_finishes():
    events, seen = run([
        [fc("find_units", unit_type="fire_truck", why="need a truck")],
        [fc("get_road_route", unit_id="ft-1", why="check road"), fc("check_nearby_incidents", why="avoid conflicts")],
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="closest by road"),
         fc("dispatch_unit", unit_id="am-1", unit_type="ambulance", why="burns likely")],
        [fc("finish", summary="Fire 1 and Amb 1 sent.")],
    ])
    final = events[-1]
    assert final["type"] == "final"
    assert [d["unit_id"] for d in final["dispatches"]] == ["ft-1", "am-1"]
    assert final["dispatches"][0]["road_km"] == 2.4 and final["dispatches"][0]["eta_min"] == 6
    assert final["uncovered"] == [] and final["summary"] == "Fire 1 and Amb 1 sent."
    # tool results went back to the model as function responses
    responses = [p["functionResponse"] for c in seen[-1]["contents"] for p in c["parts"] if "functionResponse" in p]
    assert any(r["name"] == "dispatch_unit" and r["response"]["result"]["ok"] for r in responses)
    assert seen[-1]["tools"][0]["functionDeclarations"][0]["name"] == "find_units"
    whys = [e["why"] for e in events if e["type"] == "tool_call"]
    assert "closest by road" in whys


def test_refusals_go_back_to_model_and_it_can_correct():
    events, seen = run([
        [fc("dispatch_unit", unit_id="ft-2", unit_type="fire_truck", why="nearest")],      # busy
        [fc("dispatch_unit", unit_id="ghost", unit_type="fire_truck", why="made up")],     # unknown
        [fc("dispatch_unit", unit_id="am-1", unit_type="fire_truck", why="wrong type")],   # wrong type
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="free one")],
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="again")],        # duplicate
        [fc("finish", summary="ok")],
    ])
    results = [e["result"] for e in events if e["type"] == "tool_result"]
    assert [r.get("ok") for r in results[:5]] == [False, False, False, True, False]
    assert "not free" in results[0]["error"] and "unknown" in results[1]["error"]
    final = events[-1]
    assert [d["unit_id"] for d in final["dispatches"]] == ["ft-1"]
    assert final["uncovered"] == ["ambulance"]
    assert any("ambulance" in c for c in final["verifier"]["concerns"])


def test_step_cap_stops_loop():
    events, _ = run([[fc("find_units", unit_type="ambulance", why="x")]] * 20, max_steps=3)
    assert events[-1]["steps"] == 3


def test_model_failure_is_fallback():
    async def boom(body):
        raise RuntimeError("down")

    async def go():
        return [e async for e in agent_loop.respond(SNAP, call_model=boom, route_fn=fake_route)]
    events = asyncio.run(go())
    assert events[-1]["provider"] == "fallback"


def test_no_key_is_fallback(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    async def go():
        return [e async for e in agent_loop.respond(SNAP)]
    assert asyncio.run(go())[-1]["fallbackReason"] == "gemini_key_missing"


def test_human_review_flag_and_nearby():
    events, _ = run([
        [fc("check_nearby_incidents", radius_km=2, why="x"), fc("request_human_review", why="caller sounded unsure")],
        [fc("finish", summary="flagged")],
    ])
    near = next(e for e in events if e["type"] == "tool_result" and e["name"] == "check_nearby_incidents")["result"]
    assert near["incidents"][0]["id"] == "inc-2"
    assert events[-1]["flags"] == ["caller sounded unsure"]


def test_text_without_tools_is_nudged_then_ends():
    events, seen = run([[{"text": "thinking"}], [{"text": "still talking"}]])
    assert events[-1]["type"] == "final" and len(seen) == 2


def test_sse_endpoint_streams(monkeypatch):
    from fastapi.testclient import TestClient
    from orchestrator.app import create_app

    async def fake(snap, **kw):
        yield {"type": "start"}
        yield {"type": "final", "provider": "gemini", "dispatches": []}
    monkeypatch.setattr(agent_loop, "respond", fake)
    c = TestClient(create_app())
    r = c.post("/api/agent/respond", json=SNAP)
    assert r.status_code == 200 and "text/event-stream" in r.headers["content-type"]
    assert r.text.count("data: ") == 2 and '"final"' in r.text
