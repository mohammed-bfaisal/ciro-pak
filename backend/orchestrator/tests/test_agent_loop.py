"""Multi agent response with scripted models, one script per agent. No network."""
import asyncio
import time

from orchestrator.services import agent_loop


SNAP = {
    "city": "karachi",
    "incident": {"id": "inc-1", "type": "fire", "severity": "high", "place": "Saddar", "lat": 24.86, "lon": 67.01},
    "planned_needs": ["fire_truck", "ambulance"],
    "units": [
        {"id": "ft-1", "callsign": "FIRE 1", "type": "fire_truck", "status": "available", "lat": 24.87, "lon": 67.02},
        {"id": "ft-2", "callsign": "FIRE 2", "type": "fire_truck", "status": "en_route", "lat": 24.861, "lon": 67.011},
        {"id": "am-1", "callsign": "AMB 1", "type": "ambulance", "status": "available", "lat": 24.85, "lon": 67.0},
        {"id": "am-2", "callsign": "AMB 2", "type": "ambulance", "status": "available", "lat": 24.9, "lon": 67.08},
    ],
    "open_incidents": [{"id": "inc-2", "type": "medical", "severity": "critical", "lat": 24.851, "lon": 67.001}],
}


def fc(name, **args):
    return {"functionCall": {"name": name, "args": args}}


def scripted(scripts, delay=0.0):
    """scripts maps agent name to a list of turns. Records which agents were called and when."""
    log = []
    counts = {}

    async def call(body, agent):
        counts[agent] = counts.get(agent, 0) + 1
        log.append((agent, time.monotonic()))
        if delay:
            await asyncio.sleep(delay)
        turns = scripts.get(agent, [])
        n = counts[agent]
        parts = turns[n - 1] if n <= len(turns) else [{"text": "nothing"}]
        return {"candidates": [{"content": {"role": "model", "parts": parts}}]}
    return call, log


async def fake_route(fl, fa, tl, ta):
    km = abs(fl - tl) * 100 + abs(fa - ta) * 100
    return {"distanceMeters": km * 1000, "etaMinutes": max(1, round(km * 2)), "etaSeconds": km * 120, "provider": "osrm", "coords": [[fl, fa], [tl, ta]]}


def run(scripts, snap=SNAP, delay=0.0, **kw):
    call, log = scripted(scripts, delay)

    async def go():
        return [e async for e in agent_loop.respond(snap, call_model=call, route_fn=fake_route, **kw)]
    return asyncio.run(go()), log


TEAM = {
    "commander": [
        [fc("ask_intel_agent", why="risks first"),
         fc("ask_unit_specialist", unit_type="fire_truck", brief="fastest truck", why="need a truck"),
         fc("ask_unit_specialist", unit_type="ambulance", brief="keep AMB 1 for inc-2", why="smoke casualties")],
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="specialist pick"),
         fc("dispatch_unit", unit_id="am-2", unit_type="ambulance", why="intel says keep AMB 1")],
        [fc("finish", summary="FIRE 1 and AMB 2 sent, AMB 1 kept for the critical call.")],
    ],
    "intel": [
        [fc("get_conditions", why="w"), fc("check_cameras", why="c"), fc("check_nearby_incidents", why="n")],
        [fc("report", risk="medium", findings=["critical medical 1 km away"], keep_free=["ambulance"], reliability="reliable")],
    ],
    "specialist:fire_truck": [
        [fc("find_units", unit_type="fire_truck", why="look")],
        [fc("get_road_route", unit_id="ft-1", why="road")],
        [fc("recommend", unit_id="ft-1", why="only free truck")],
    ],
    "specialist:ambulance": [
        [fc("find_units", unit_type="ambulance", why="look")],
        [fc("get_road_route", unit_id="am-1", why="a"), fc("get_road_route", unit_id="am-2", why="b")],
        [fc("recommend", unit_id="am-2", backup_unit_id="am-1", why="brief says keep AMB 1")],
    ],
}


def test_commander_spawns_a_team_and_dispatches():
    events, log = run(TEAM)
    final = events[-1]
    assert final["type"] == "final"
    assert set(final["agents"]) >= {"commander", "intel", "specialist:fire_truck", "specialist:ambulance"}
    assert [d["unit_id"] for d in final["dispatches"]] == ["ft-1", "am-2"]
    assert final["uncovered"] == [] and "AMB 1 kept" in final["summary"]
    spawns = [e["agent"] for e in events if e["type"] == "spawn"]
    assert set(spawns) == {"intel", "specialist:fire_truck", "specialist:ambulance"}
    done = {e["agent"]: e for e in events if e["type"] == "agent_done"}
    assert done["specialist:ambulance"]["result"]["unit_id"] == "am-2" and done["intel"]["source"] == "gemini"
    assert all("agent" in e for e in events if e["type"] != "final")


def test_sub_agents_run_in_parallel():
    events, log = run(TEAM, delay=0.2)
    # three sub agents each take 2 or 3 model turns of 0.2 s. Run one after another that is over 1.6 s.
    first = {a: t for a, t in reversed(log)}
    starts = sorted(first[a] for a in ("intel", "specialist:fire_truck", "specialist:ambulance"))
    assert starts[-1] - starts[0] < 0.15, "sub agents should start together"
    tool_agents = [e["agent"] for e in events if e["type"] == "tool_call"]
    i = tool_agents.index("specialist:ambulance")
    assert "intel" in tool_agents[i:] or "specialist:fire_truck" in tool_agents[i:], "steps interleave"


def test_nearby_incident_tells_intel_which_unit_to_keep():
    events, _ = run(TEAM)
    near = next(e for e in events if e["type"] == "tool_result" and e["name"] == "check_nearby_incidents")["result"]
    assert near["incidents"][0]["id"] == "inc-2"
    assert "AMB 1" in near["incidents"][0]["its_nearest_free_units"]["ambulance"]


def test_refusals_go_back_to_the_commander():
    scripts = dict(TEAM)
    scripts["commander"] = [
        [fc("ask_unit_specialist", unit_type="fire_truck", why="x")],
        [fc("dispatch_unit", unit_id="ft-2", unit_type="fire_truck", why="busy one")],
        [fc("dispatch_unit", unit_id="ghost", unit_type="fire_truck", why="made up")],
        [fc("dispatch_unit", unit_id="am-1", unit_type="fire_truck", why="wrong type")],
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="right")],
        [fc("dispatch_unit", unit_id="ft-1", unit_type="fire_truck", why="again")],
        [fc("finish", summary="ok")],
    ]
    events, _ = run(scripts)
    res = [e["result"] for e in events if e["type"] == "tool_result" and e["agent"] == "commander" and e["name"] == "dispatch_unit"]
    assert [r.get("ok") for r in res] == [False, False, False, True, False]
    final = events[-1]
    assert [d["unit_id"] for d in final["dispatches"]][0] == "ft-1"
    assert final["dispatches"][1]["unit_type"] == "ambulance" and "safety net" in final["dispatches"][1]["why"]
    assert final["uncovered"] == []


def test_specialist_bad_recommendation_is_refused_then_fixed():
    scripts = dict(TEAM)
    scripts["specialist:fire_truck"] = [
        [fc("recommend", unit_id="ft-2", why="busy")],
        [fc("recommend", unit_id="ft-1", why="free")],
    ]
    events, _ = run(scripts)
    refused = [e for e in events if e["type"] == "tool_result" and e["agent"] == "specialist:fire_truck" and e["name"] == "recommend"]
    assert refused and refused[0]["result"]["ok"] is False
    done = next(e for e in events if e["type"] == "agent_done" and e["agent"] == "specialist:fire_truck")
    assert done["result"]["unit_id"] == "ft-1" and done["source"] == "gemini"


def test_failed_sub_agent_falls_back_to_code():
    scripts = dict(TEAM)
    scripts["specialist:ambulance"] = [[{"text": "hm"}], [{"text": "hm"}]]
    events, _ = run(scripts)
    done = next(e for e in events if e["type"] == "agent_done" and e["agent"] == "specialist:ambulance")
    assert done["source"] == "code" and done["result"]["unit_id"] in ("am-1", "am-2")


def test_step_cap_and_time_cap():
    events, _ = run({"commander": [[fc("request_human_review", why="x")]] * 20}, max_steps=3)
    assert events[-1]["steps"] == 3


def test_commander_model_failure_is_fallback():
    async def boom(body, agent):
        raise RuntimeError("down")

    async def go():
        return [e async for e in agent_loop.respond(SNAP, call_model=boom, route_fn=fake_route)]
    assert asyncio.run(go())[-1]["provider"] == "fallback"


def test_no_key_is_fallback(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    async def go():
        return [e async for e in agent_loop.respond(SNAP)]
    assert asyncio.run(go())[-1]["fallbackReason"] == "gemini_key_missing"


def test_tool_results_reach_the_model_as_function_responses():
    bodies = []
    call, _ = scripted(TEAM)

    async def spy(body, agent):
        if agent == "commander":
            bodies.append([c for c in body["contents"]])
        return await call(body, agent)

    async def go():
        return [e async for e in agent_loop.respond(SNAP, call_model=spy, route_fn=fake_route)]
    asyncio.run(go())
    second = bodies[1]
    names = [p["functionResponse"]["name"] for c in second for p in c["parts"] if "functionResponse" in p]
    assert names.count("ask_unit_specialist") == 2 and "ask_intel_agent" in names


def test_sse_endpoint_streams(monkeypatch):
    from fastapi.testclient import TestClient
    from orchestrator.app import create_app

    async def fake(snap, **kw):
        yield {"type": "start"}
        yield {"type": "final", "provider": "gemini", "dispatches": []}
    monkeypatch.setattr(agent_loop, "respond", fake)
    r = TestClient(create_app()).post("/api/agent/respond", json=SNAP)
    assert r.status_code == 200 and "text/event-stream" in r.headers["content-type"]
    assert r.text.count("data: ") == 2 and '"final"' in r.text


def test_agents_status_endpoint_lists_the_team():
    from fastapi.testclient import TestClient
    from orchestrator.app import create_app
    r = TestClient(create_app()).get("/api/agents")
    assert r.status_code == 200
    c = r.json()["commander"]
    assert "ask_intel_agent" in c["tools"] and "ask_unit_specialist" in c["tools"]


def test_safety_net_covers_a_planned_need_the_commander_skipped():
    scripts = dict(TEAM)
    scripts["commander"] = [TEAM["commander"][0],
                            [fc("dispatch_unit", unit_id="am-2", unit_type="ambulance", why="only ambulance")],
                            [fc("finish", summary="sent an ambulance")]]
    events, _ = run(scripts)
    final = events[-1]
    types = [d["unit_type"] for d in final["dispatches"]]
    assert "fire_truck" in types and final["uncovered"] == []
    assert any(e["type"] == "note" and "Safety net" in e["text"] for e in events)


def test_mock_weather_never_reaches_the_agents(monkeypatch):
    monkeypatch.delenv("WEATHER_API_KEY", raising=False)
    w = agent_loop.World(SNAP)
    res = asyncio.run(agent_loop.info_tool(w, "get_conditions", {}, fake_route))
    assert res["weather"]["provider"] == "none" and "unknown" in res["weather"]["text"]


def test_find_units_shows_the_real_station():
    snap = {**SNAP, "units": [{**SNAP["units"][0], "station": "Saddar Fire Station"}]}
    res = asyncio.run(agent_loop.info_tool(agent_loop.World(snap), "find_units", {"unit_type": "fire_truck"}, fake_route))
    assert res["units"][0]["station"] == "Saddar Fire Station"


def test_finished_runs_are_stored_and_listed(monkeypatch):
    from fastapi.testclient import TestClient
    from orchestrator.app import create_app

    async def fake(snap, **kw):
        yield {"type": "start", "agent": "commander"}
        yield {"type": "final", "provider": "gemini", "agents": ["commander", "intel"], "summary": "sent FIRE 2",
               "dispatches": [{"unit_id": "ft-2", "unit_type": "fire_truck", "callsign": "FIRE 2", "road_km": 3.2, "eta_min": 5, "why": "fastest"}]}
    monkeypatch.setattr(agent_loop, "respond", fake)
    c = TestClient(create_app())
    r = c.post("/api/agent/respond", json=SNAP)
    assert '"stored_in": "memory"' in r.text
    runs = c.get("/api/agent/runs").json()
    assert runs["source"] == "memory" and runs["runs"][0]["dispatches"][0]["callsign"] == "FIRE 2"
    assert runs["runs"][0]["trace"][0]["type"] == "start"
