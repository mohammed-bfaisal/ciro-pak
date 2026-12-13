"""Multi agent incident response on Gemini function calling.

A team of agents works every incident. Each agent has its own Gemini conversation, its own tools and its own step budget.

commander       leads. It spawns the other agents with tools, reads their reports, dispatches units, finishes.
intel           spawned by the commander. Checks weather, traffic, cameras and nearby incidents, reports the risks.
specialist:X    one per unit type, spawned by the commander, several at once in parallel. Finds free units of its type,
                compares real road routes, recommends one unit and a backup, following the commander's brief.
verifier        reviews the commander's final plan and may raise concerns.

When the commander asks for several agents in one turn they run concurrently (asyncio.gather), and their steps stream
to the console as they happen, each tagged with the agent that took it.

Safety rules that do not depend on any model.
1. Only the commander dispatches, and every dispatch is checked against the snapshot. Unknown, busy, wrong type or
   repeated units are refused, and the refusal goes back to the model as a tool result.
2. Every agent has a step cap, and the whole response has a time cap.
3. If a sub agent's model fails, its job is done by plain code (nearest unit by road, raw intel) and marked as such.
4. If the commander's model fails before any dispatch, provider is "fallback" and the console uses its rules.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import random
import time
from typing import Any, AsyncIterator, Awaitable, Callable

import httpx

from . import agents as role_agents
from . import gemini

logger = logging.getLogger(__name__)

MAX_STEPS = 8          # commander turns
SUB_STEPS = 5          # turns for each sub agent
MAX_SECONDS = 55.0
UNIT_TYPES = role_agents.UNIT_TYPES

# call_model(body, agent_name) -> Gemini generateContent response
ModelCall = Callable[[dict[str, Any], str], Awaitable[dict[str, Any]]]
RouteFn = Callable[[float, float, float, float], Awaitable[dict[str, Any]]]
Emit = Callable[[dict[str, Any]], None]


def _obj(props: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": required}


WHY = {"why": {"type": "string", "description": "one short sentence of reasoning, shown to the operator"}}

# ── prompts and tools ────────────────────────────────────────────────────────
COMMANDER_SYSTEM = (
    "You are CIRO, the incident commander of an emergency dispatch centre in Pakistan, leading a team of AI agents. "
    "You do not search for units yourself. You delegate. "
    "Step 1. In ONE turn, call ask_intel_agent and call ask_unit_specialist once for every unit type the incident needs, "
    "so they all work in parallel. Give each specialist a brief, for example which units to avoid using. "
    "Step 2. Read their reports. Dispatch with dispatch_unit, one call per unit, usually the specialist's recommendation, "
    "the backup if intel says the first choice should be kept for a more severe incident nearby. "
    "Step 3. If intel reports an unreliable report or danger to responders, still send the primary unit and call request_human_review. "
    "Step 4. Call finish with a two sentence summary for the operator. "
    "Cover every planned need unless no unit is free. You may add at most two extra unit types if clearly needed. "
    "If a dispatch is refused, read why and fix it. Be fast."
)
INTEL_SYSTEM = (
    "You are the intel agent of an emergency dispatch team in Pakistan. Find out what affects the response. "
    "In one turn call get_conditions, check_cameras and check_nearby_incidents. Then call report. "
    "Flag a more severe incident nearby whose nearest units should be kept free, a report that looks unreliable, "
    "and road or weather risks. Be brief and factual, use only what the tools returned."
)
SPECIALIST_SYSTEM = (
    "You are a {t} specialist agent on an emergency dispatch team in Pakistan. The commander needs one {t}. "
    "Call find_units, then get_road_route for the two or three closest in the same turn, then call recommend with the unit "
    "that arrives fastest by road and a backup. Follow the commander's brief, it may tell you to keep a unit free. "
    "Use only ids the tools returned."
)

T_FIND = {"name": "find_units", "description": "Nearest free units of one type, by straight line. Returns id, callsign, km.",
          "parameters": _obj({"unit_type": {"type": "string", "enum": UNIT_TYPES}, "limit": {"type": "integer"}, **WHY}, ["unit_type"])}
T_ROUTE = {"name": "get_road_route", "description": "Real road route from a unit to the incident. Road km, ETA minutes, provider.",
           "parameters": _obj({"unit_id": {"type": "string"}, **WHY}, ["unit_id"])}
T_NEAR = {"name": "check_nearby_incidents", "description": "Other open incidents near this one with severity and distance.",
          "parameters": _obj({"radius_km": {"type": "number"}, **WHY}, [])}
T_COND = {"name": "get_conditions", "description": "Weather in the city and traffic at the incident.", "parameters": _obj({**WHY}, [])}
T_CAMS = {"name": "check_cameras", "description": "Gemini looks at the still from the camera covering the incident, or the nearest one, and says what it sees and whether it matches the report.", "parameters": _obj({**WHY}, [])}

INTEL_TOOLS = [T_COND, T_CAMS, T_NEAR,
               {"name": "report", "description": "Final intel report to the commander.",
                "parameters": _obj({"risk": {"type": "string", "enum": ["low", "medium", "high"]},
                                    "findings": {"type": "array", "items": {"type": "string"}},
                                    "keep_free": {"type": "array", "items": {"type": "string"}, "description": "unit types to keep free for a more severe incident nearby"},
                                    "reliability": {"type": "string", "enum": ["reliable", "uncertain", "doubtful"]}, **WHY},
                                   ["risk", "findings"])}]
SPEC_TOOLS = [T_FIND, T_ROUTE,
              {"name": "recommend", "description": "Final recommendation to the commander.",
               "parameters": _obj({"unit_id": {"type": "string"}, "backup_unit_id": {"type": "string"}, **WHY}, ["unit_id"])}]
COMMANDER_TOOLS = [
    {"name": "ask_intel_agent", "description": "Spawn the intel agent. Returns its report on risks, conditions and nearby incidents.",
     "parameters": _obj({**WHY}, [])},
    {"name": "ask_unit_specialist", "description": "Spawn a specialist agent for one unit type. Returns its recommended unit, a backup, and road ETAs.",
     "parameters": _obj({"unit_type": {"type": "string", "enum": UNIT_TYPES}, "brief": {"type": "string", "description": "instructions for the specialist"}, **WHY}, ["unit_type"])},
    {"name": "dispatch_unit", "description": "Send one unit. Refused with a reason if it is unknown, busy, the wrong type or already sent.",
     "parameters": _obj({"unit_id": {"type": "string"}, "unit_type": {"type": "string", "enum": UNIT_TYPES}, **WHY}, ["unit_id", "unit_type"])},
    {"name": "request_human_review", "description": "Flag the incident for the human operator.", "parameters": _obj({**WHY}, [])},
    {"name": "finish", "description": "End the response with a short summary for the operator.",
     "parameters": _obj({"summary": {"type": "string"}, **WHY}, ["summary"])},
]


# ── world ────────────────────────────────────────────────────────────────────
def _km(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lon - a_lon) / 2) ** 2
    return 2 * 6371.0 * math.asin(min(1.0, math.sqrt(h)))


def _f(x: Any, default: float | None = None) -> float | None:
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


class World:
    """The snapshot the console sent, plus what the team has done in this run. Shared by all agents."""

    FREE = {"available", "idle", "free", "returning", None, ""}

    def __init__(self, snap: dict[str, Any]):
        inc = snap.get("incident") or {}
        self.incident = inc
        self.lat, self.lon = _f(inc.get("lat")), _f(inc.get("lon"))
        if self.lat is None or self.lon is None:
            raise ValueError("incident needs lat and lon")
        self.city = str(snap.get("city") or "karachi").lower()
        self.units = {str(u["id"]): u for u in (snap.get("units") or [])
                      if isinstance(u, dict) and u.get("id") and _f(u.get("lat")) is not None and _f(u.get("lon")) is not None}
        self.open_incidents = [o for o in (snap.get("open_incidents") or []) if isinstance(o, dict) and o.get("id") != inc.get("id")]
        self.planned = [t for t in (snap.get("planned_needs") or []) if t in UNIT_TYPES]
        self.assigned_types = [t for t in (snap.get("assigned_types") or []) if t in UNIT_TYPES]
        self.verification = snap.get("verification")
        self.dispatched: list[dict[str, Any]] = []
        self.flags: list[str] = []
        self.routes: dict[str, dict[str, Any]] = {}
        self.reports: dict[str, Any] = {}
        self.summary = ""

    def used(self) -> set[str]:
        return {d["unit_id"] for d in self.dispatched}

    def free(self, u: dict[str, Any]) -> bool:
        return str(u.get("status") or "").lower() in self.FREE and u["id"] not in self.used()

    def dist(self, u: dict[str, Any]) -> float:
        return _km(self.lat, self.lon, float(u["lat"]), float(u["lon"]))

    def cs(self, uid: str) -> str:
        u = self.units.get(uid)
        return (u.get("callsign") or uid) if u else uid


async def _default_route(fl: float, fa: float, tl: float, ta: float) -> dict[str, Any]:
    from .proxy_routes import get_route
    return await get_route(fl, fa, tl, ta)


# ── shared tools ─────────────────────────────────────────────────────────────
async def _route(w: World, uid: str, route_fn: RouteFn) -> dict[str, Any] | None:
    u = w.units.get(uid)
    if not u:
        return None
    if uid not in w.routes:
        w.routes[uid] = await route_fn(float(u["lon"]), float(u["lat"]), w.lon, w.lat)
    return w.routes[uid]


def _route_view(uid: str, r: dict[str, Any]) -> dict[str, Any]:
    return {"unit_id": uid, "road_km": round((r.get("distanceMeters") or 0) / 1000, 2), "eta_min": r.get("etaMinutes"),
            "provider": r.get("provider"), "traffic_delay_min": round((r.get("trafficDelaySeconds") or 0) / 60, 1)}


async def info_tool(w: World, name: str, args: dict[str, Any], route_fn: RouteFn) -> dict[str, Any]:
    if name == "find_units":
        t = args.get("unit_type")
        if t not in UNIT_TYPES:
            return {"error": f"unknown unit_type, use one of {UNIT_TYPES}"}
        lim = max(1, min(5, int(_f(args.get("limit"), 3) or 3)))
        pool = sorted((u for u in w.units.values() if u.get("type") == t and w.free(u)), key=w.dist)[:lim]
        return {"unit_type": t, "units": [{"id": u["id"], "callsign": u.get("callsign") or u["id"], **({"station": u["station"]} if u.get("station") else {}), "straight_km": round(w.dist(u), 2)} for u in pool],
                "note": "none free" if not pool else ""}
    if name == "get_road_route":
        uid = str(args.get("unit_id"))
        r = await _route(w, uid, route_fn)
        return _route_view(uid, r) if r else {"error": "unknown unit_id, get ids from find_units"}
    if name == "check_nearby_incidents":
        rad = _f(args.get("radius_km"), 6.0) or 6.0
        near = []
        for o in w.open_incidents:
            la, lo = _f(o.get("lat")), _f(o.get("lon"))
            if la is None or lo is None:
                continue
            d = _km(w.lat, w.lon, la, lo)
            if d <= rad:
                near.append({"id": o.get("id"), "type": o.get("type"), "severity": o.get("severity"), "km": round(d, 2), "status": o.get("status")})
        near.sort(key=lambda x: x["km"])
        # nearest free unit of each type to each nearby incident, so intel can say which to keep
        for n in near[:3]:
            o = next(x for x in w.open_incidents if x.get("id") == n["id"])
            best = {}
            for u in w.units.values():
                if w.free(u):
                    d = _km(float(o["lat"]), float(o["lon"]), float(u["lat"]), float(u["lon"]))
                    if u.get("type") not in best or d < best[u["type"]][0]:
                        best[u["type"]] = (d, u)
            n["its_nearest_free_units"] = {t: f"{v[1].get('callsign') or v[1]['id']} ({v[1]['id']}) {round(v[0], 2)} km" for t, v in best.items()}
        return {"radius_km": rad, "incidents": near[:6]}
    if name == "get_conditions":
        from .proxy_routes import CITIES, get_weather, simulated_traffic
        city = w.city if w.city in CITIES else "karachi"
        weather = None
        try:
            from . import hazards
            live = await asyncio.wait_for(hazards.current(w.lat, w.lon), 8)
            if live.get("now") and not (live.get("errors") or {}).get("weather"):
                weather = {"text": hazards.describe(live), "provider": "open-meteo"}
        except Exception:
            weather = None
        if weather is None:
            try:
                wx = await asyncio.wait_for(get_weather(city), 6)
                prov = str((wx.get("rawData") or {}).get("provider") or "")
                # A canned weather text must never steer a dispatch. Only a live feed is passed to the agents.
                weather = {"text": wx.get("content"), "provider": prov} if prov and "mock" not in prov.lower() else {"text": "unknown, no live weather feed is configured", "provider": "none"}
            except Exception:
                weather = {"text": "unavailable"}
        tr = simulated_traffic(w.lat, w.lon)
        return {"weather": weather, "traffic": {"congestion": tr["congestionLevel"], "speed_kmh": tr["currentSpeed"], "provider": tr["provider"]}}
    if name == "check_cameras":
        from . import camera_vision
        try:
            seen = await asyncio.wait_for(camera_vision.look(w.lat, w.lon, w.incident.get("type"), w.incident.get("description")), 25)
        except Exception:
            seen = {"camera": None, "note": "camera check timed out"}
        return {**seen, "report_credibility": w.incident.get("credibility")}
    return {"error": f"unknown tool {name}"}


def dispatch(w: World, args: dict[str, Any]) -> dict[str, Any]:
    uid, t = str(args.get("unit_id")), args.get("unit_type")
    u = w.units.get(uid)
    if not u:
        return {"ok": False, "error": "unknown unit_id, use an id a specialist returned"}
    if uid in w.used():
        return {"ok": False, "error": "already dispatched in this response"}
    if not w.free(u):
        return {"ok": False, "error": f"unit is {u.get('status')}, not free"}
    if u.get("type") != t:
        return {"ok": False, "error": f"unit is a {u.get('type')}, not a {t}"}
    if len(w.dispatched) >= 6:
        return {"ok": False, "error": "six units already sent, the limit for one incident"}
    r = w.routes.get(uid)
    w.dispatched.append({"unit_id": uid, "unit_type": t, "callsign": u.get("callsign") or uid, "why": str(args.get("why") or "")[:240],
                         "straight_km": round(w.dist(u), 2),
                         "road_km": round((r.get("distanceMeters") or 0) / 1000, 2) if r else None,
                         "eta_min": r.get("etaMinutes") if r else None, "coords": r.get("coords") if r else None})
    covered = set(w.assigned_types) | {x["unit_type"] for x in w.dispatched}
    return {"ok": True, "unit_id": uid, "still_uncovered": [p for p in w.planned if p not in covered]}


# ── one agent's loop ─────────────────────────────────────────────────────────
Handler = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]


async def run_agent(agent: str, system: str, tools: list[dict[str, Any]], brief: str, handler: Handler, terminal: str,
                    call_model: ModelCall, emit: Emit, max_steps: int, deadline: float) -> tuple[dict[str, Any] | None, int, str | None]:
    """Runs one agent until it calls its terminal tool. Returns (terminal args or None, steps, failure reason or None).
    Several function calls in one turn run concurrently."""
    contents: list[dict[str, Any]] = [{"role": "user", "parts": [{"text": brief}]}]
    steps, nudged = 0, False
    while steps < max_steps:
        if time.monotonic() > deadline:
            return None, steps, "time_limit"
        steps += 1
        body = {"systemInstruction": {"parts": [{"text": system}]}, "contents": contents, "tools": [{"functionDeclarations": tools}],
                "toolConfig": {"functionCallingConfig": {"mode": "ANY"}}, "generationConfig": {"temperature": 0.2, "maxOutputTokens": 900}}
        try:
            data = await asyncio.wait_for(call_model(body, agent), timeout=max(2.0, deadline - time.monotonic()))
        except Exception as exc:
            logger.warning("agent %s model call failed, %s", agent, exc)
            return None, steps, "model_unavailable"
        parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
        for p in parts:
            if isinstance(p, dict) and p.get("text") and not p.get("thought"):
                emit({"type": "thought", "agent": agent, "text": p["text"].strip()[:400]})
        calls = [p["functionCall"] for p in parts if isinstance(p, dict) and p.get("functionCall")]
        if not calls:
            if nudged:
                return None, steps, "no_tool_call"
            nudged = True
            contents += [{"role": "model", "parts": parts or [{"text": "..."}]},
                         {"role": "user", "parts": [{"text": f"Use the tools, and end with {terminal}."}]}]
            continue
        contents.append({"role": "model", "parts": parts})
        final = next((fc for fc in calls if fc.get("name") == terminal), None)
        others = [fc for fc in calls if fc.get("name") != terminal]

        async def one(fc: dict[str, Any]) -> dict[str, Any]:
            name, args = fc.get("name", ""), fc.get("args") or {}
            emit({"type": "tool_call", "agent": agent, "step": steps, "name": name,
                  "args": {k: v for k, v in args.items() if k != "why"}, "why": str(args.get("why") or "")[:240]})
            try:
                res = await handler(name, args)
            except Exception as exc:
                logger.warning("agent %s tool %s failed, %s", agent, name, exc)
                res = {"error": f"tool failed, {type(exc).__name__}"}
            emit({"type": "tool_result", "agent": agent, "step": steps, "name": name, "result": res})
            fr: dict[str, Any] = {"name": name, "response": {"result": res}}
            if fc.get("id"):
                fr["id"] = fc["id"]
            return {"functionResponse": fr}

        replies = list(await asyncio.gather(*(one(fc) for fc in others)))
        if final is not None:
            args = final.get("args") or {}
            emit({"type": "tool_call", "agent": agent, "step": steps, "name": terminal,
                  "args": {k: v for k, v in args.items() if k != "why"}, "why": str(args.get("why") or "")[:240]})
            check = await handler(terminal, args)
            if check.get("ok", True) and not check.get("error"):
                return args, steps, None
            emit({"type": "tool_result", "agent": agent, "step": steps, "name": terminal, "result": check})
            fr = {"name": terminal, "response": {"result": check}}
            if final.get("id"):
                fr["id"] = final["id"]
            replies.append({"functionResponse": fr})
        contents.append({"role": "user", "parts": replies})
    return None, steps, "step_limit"


# ── sub agents ───────────────────────────────────────────────────────────────
def _brief(w: World, extra: dict[str, Any] | None = None) -> str:
    i = w.incident
    return json.dumps({"incident": {k: i.get(k) for k in ("id", "type", "severity", "place", "description", "hazards", "credibility")},
                       "planned_needs": w.planned, "already_assigned_types": w.assigned_types, "city": w.city, **(extra or {})}, ensure_ascii=False)


async def intel_agent(w: World, call_model: ModelCall, route_fn: RouteFn, emit: Emit, deadline: float) -> dict[str, Any]:
    agent = "intel"
    emit({"type": "spawn", "agent": agent, "parent": "commander", "task": "risks, conditions, cameras, nearby incidents"})
    seen: dict[str, Any] = {}

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "report":
            return {"ok": True}
        r = await info_tool(w, name, args, route_fn)
        seen[name] = r
        return r

    out, steps, fail = await run_agent(agent, INTEL_SYSTEM, INTEL_TOOLS, _brief(w), handler, "report", call_model, emit, SUB_STEPS, deadline)
    if out is None:  # plain code does the job
        for n in ("get_conditions", "check_cameras", "check_nearby_incidents"):
            if n not in seen:
                seen[n] = await info_tool(w, n, {}, route_fn)
        near = seen["check_nearby_incidents"]["incidents"]
        out = {"risk": "unknown", "findings": [f"{len(near)} other incidents nearby"] if near else ["no other incidents nearby"],
               "raw": seen, "source": "code", "failure": fail}
    else:
        out = {**{k: v for k, v in out.items() if k != "why"}, "why": out.get("why"), "source": "gemini",
               "nearby": (seen.get("check_nearby_incidents") or {}).get("incidents", [])}
    w.reports[agent] = out
    emit({"type": "agent_done", "agent": agent, "steps": steps, "source": out["source"],
          "result": {k: out.get(k) for k in ("risk", "findings", "keep_free", "reliability")}})
    return out


async def specialist_agent(w: World, unit_type: str, brief: str, call_model: ModelCall, route_fn: RouteFn, emit: Emit, deadline: float) -> dict[str, Any]:
    agent = f"specialist:{unit_type}"
    emit({"type": "spawn", "agent": agent, "parent": "commander", "task": f"best {unit_type.replace('_', ' ')}" + (f". {brief}" if brief else "")})

    def ok_unit(uid: Any) -> bool:
        u = w.units.get(str(uid))
        return bool(u and u.get("type") == unit_type and w.free(u))

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "recommend":
            if not ok_unit(args.get("unit_id")):
                return {"ok": False, "error": f"{args.get('unit_id')} is not a free {unit_type}, use an id from find_units"}
            return {"ok": True}
        if name == "find_units":
            args = {**args, "unit_type": unit_type}
        return await info_tool(w, name, args, route_fn)

    out, steps, fail = await run_agent(agent, SPECIALIST_SYSTEM.format(t=unit_type.replace("_", " ")), SPEC_TOOLS,
                                       _brief(w, {"commander_brief": brief or "none"}), handler, "recommend", call_model, emit, SUB_STEPS, deadline)
    pool = sorted((u for u in w.units.values() if u.get("type") == unit_type and w.free(u)), key=w.dist)[:3]
    if out is None:  # plain code, fastest by road among the three closest
        if not pool:
            res = {"unit_type": unit_type, "unit_id": None, "note": "no free unit", "source": "code"}
        else:
            routed = []
            for u in pool:
                r = await _route(w, u["id"], route_fn)
                routed.append((r.get("etaSeconds") or 1e9, u["id"]))
            routed.sort()
            res = {"unit_type": unit_type, "unit_id": routed[0][1], "backup_unit_id": routed[1][1] if len(routed) > 1 else None,
                   "why": "fastest by road", "source": "code", "failure": fail}
    else:
        res = {"unit_type": unit_type, "unit_id": out.get("unit_id"),
               "backup_unit_id": out.get("backup_unit_id") if ok_unit(out.get("backup_unit_id")) else None,
               "why": str(out.get("why") or "")[:240], "source": "gemini"}
    opts = []
    for u in pool:
        r = w.routes.get(u["id"])
        opts.append({"id": u["id"], "callsign": u.get("callsign") or u["id"], **({"road_km": _route_view(u["id"], r)["road_km"], "eta_min": r.get("etaMinutes")} if r else {"straight_km": round(w.dist(u), 2)})})
    res["options"] = opts
    if res.get("unit_id"):
        res["callsign"] = w.cs(res["unit_id"])
    w.reports[agent] = res
    emit({"type": "agent_done", "agent": agent, "steps": steps, "source": res["source"],
          "result": {k: res.get(k) for k in ("unit_id", "callsign", "backup_unit_id", "why", "note")}})
    return res


# ── the commander and the stream ─────────────────────────────────────────────
async def _gemini_call(body: dict[str, Any], agent: str = "") -> dict[str, Any]:
    key = gemini.api_key()
    model = (os.getenv("GEMINI_AGENT_MODEL") or gemini.model_name()).strip()
    async with httpx.AsyncClient(timeout=20.0) as c:
        for attempt in range(4):
            r = await c.post(f"{gemini.GEMINI_BASE}/{model}:generateContent", headers={"x-goog-api-key": key, "Content-Type": "application/json"}, json=body)
            if r.status_code in (429, 500, 503) and attempt < 3:  # rate limit or overload, back off and retry
                await asyncio.sleep(2.0 * (attempt + 1) + random.random())
                continue
            r.raise_for_status()
            return r.json()
    raise RuntimeError("unreachable")


async def _orchestrate(snap: dict[str, Any], call_model: ModelCall | None, route_fn: RouteFn, emit: Emit,
                       max_steps: int, max_seconds: float) -> None:
    t0 = time.monotonic()
    deadline = t0 + max_seconds
    try:
        w = World(snap)
    except ValueError as exc:
        emit({"type": "final", "provider": "fallback", "fallbackReason": str(exc), "dispatches": [], "flags": [], "summary": "", "steps": 0, "agents": []})
        return
    real = call_model is None
    if real:
        if not gemini.available():
            emit({"type": "final", "provider": "fallback", "fallbackReason": "gemini_key_missing", "dispatches": [], "flags": [], "summary": "", "steps": 0, "agents": []})
            return
        call_model = _gemini_call
    model = (os.getenv("GEMINI_AGENT_MODEL") or gemini.model_name()).strip()
    emit({"type": "start", "agent": "commander", "model": model, "incident": w.incident.get("id"), "planned": w.planned})
    spawned: list[str] = ["commander"]
    lock = asyncio.Lock()

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "ask_intel_agent":
            spawned.append("intel")
            r = await intel_agent(w, call_model, route_fn, emit, deadline)
            return {k: v for k, v in r.items() if k != "raw"}
        if name == "ask_unit_specialist":
            t = args.get("unit_type")
            if t not in UNIT_TYPES:
                return {"error": f"unknown unit_type, use one of {UNIT_TYPES}"}
            spawned.append(f"specialist:{t}")
            return await specialist_agent(w, t, str(args.get("brief") or "")[:300], call_model, route_fn, emit, deadline)
        if name == "dispatch_unit":
            async with lock:
                res = dispatch(w, args)
            if res.get("ok"):
                emit({"type": "dispatch", "agent": "commander", **{k: v for k, v in w.dispatched[-1].items() if k != "coords"}})
            return res
        if name == "request_human_review":
            w.flags.append(str(args.get("why") or "agent asked for review")[:240])
            emit({"type": "flag", "agent": "commander", "text": w.flags[-1]})
            return {"ok": True, "note": "operator notified"}
        if name == "finish":
            w.summary = str(args.get("summary") or "")[:500]
            return {"ok": True}
        return {"error": f"unknown tool {name}"}

    out, steps, fail = await run_agent("commander", COMMANDER_SYSTEM, COMMANDER_TOOLS, _brief(w, {"free_units_known": len([u for u in w.units.values() if w.free(u)])}),
                                       handler, "finish", call_model, emit, max_steps, deadline)
    if fail and not w.dispatched:
        emit({"type": "final", "provider": "fallback", "fallbackReason": fail, "dispatches": [], "flags": w.flags, "summary": "", "steps": steps, "agents": spawned})
        return
    if fail:
        emit({"type": "note", "agent": "commander", "text": f"Commander stopped early ({fail}), keeping the units already sent."})
    # Safety net. Every planned need gets a unit when one is free, even if the commander skipped it.
    for need in w.planned:
        if need in set(w.assigned_types) | {d["unit_type"] for d in w.dispatched}:
            continue
        rep = w.reports.get(f"specialist:{need}") or {}
        pick = rep.get("unit_id") if rep.get("unit_id") and w.free(w.units.get(rep["unit_id"], {"id": "", "status": "x"})) else None
        how = "its specialist's pick"
        if not pick:
            pool = sorted((u for u in w.units.values() if u.get("type") == need and w.free(u)), key=w.dist)[:3]
            best = None
            for u in pool:
                r = await _route(w, u["id"], route_fn)
                if best is None or (r.get("etaSeconds") or 1e9) < best[0]:
                    best = ((r.get("etaSeconds") or 1e9), u["id"])
            pick, how = (best[1] if best else None), "fastest by road"
        if pick:
            res = dispatch(w, {"unit_id": pick, "unit_type": need, "why": f"safety net, the commander left {need.replace('_', ' ')} uncovered, sent {how}"})
            if res.get("ok"):
                emit({"type": "note", "agent": "commander", "text": f"Safety net. {need.replace('_', ' ')} was a planned need and no unit was sent, code sent {w.cs(pick)} ({how})."})
                emit({"type": "dispatch", "agent": "commander", **{k: v for k, v in w.dispatched[-1].items() if k != "coords"}})
    covered = set(w.assigned_types) | {d["unit_type"] for d in w.dispatched}
    uncovered = [p for p in w.planned if p not in covered]
    verdict: dict[str, Any] = {"approve": True, "concerns": [], "provider": "local"}
    if w.dispatched:
        if real:
            spawned.append("verifier")
            emit({"type": "spawn", "agent": "verifier", "parent": "commander", "task": "review the final plan"})
            v = await role_agents.run("verifier", {"incident": {k: w.incident.get(k) for k in ("type", "severity", "place")},
                                                    "plan": [{"unit_id": d["unit_id"], "type": d["unit_type"], "callsign": d["callsign"], "road_km": d["road_km"], "eta_min": d["eta_min"], "reason": d["why"]} for d in w.dispatched],
                                                    "nearby_incidents": (w.reports.get("intel") or {}).get("nearby", []),
                                                    "uncovered": uncovered, "intel": {k: (w.reports.get("intel") or {}).get(k) for k in ("risk", "findings")}})
            if v.get("provider") in ("gemini", "gemma"):
                verdict = {"approve": v.get("approve", True), "concerns": v.get("concerns", []), "provider": v["provider"], "model": v.get("model")}
        if uncovered:
            verdict["concerns"] = list(verdict["concerns"]) + [f"no unit sent for {', '.join(uncovered)}"]
        emit({"type": "verifier", "agent": "verifier", **verdict})
    emit({"type": "final", "provider": "gemini" if real else "agent", "model": model, "dispatches": w.dispatched, "flags": w.flags,
          "uncovered": uncovered, "verifier": verdict, "agents": spawned,
          "summary": w.summary or (f"Sent {', '.join(d['callsign'] for d in w.dispatched)}." if w.dispatched else "No unit sent."),
          "steps": steps, "seconds": round(time.monotonic() - t0, 1), "partial": bool(fail)})


async def respond(snap: dict[str, Any], call_model: ModelCall | None = None, route_fn: RouteFn = _default_route,
                  max_steps: int = MAX_STEPS, max_seconds: float = MAX_SECONDS) -> AsyncIterator[dict[str, Any]]:
    """Runs the team and yields every agent's steps as they happen. The last event is always type final."""
    q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    async def guarded() -> None:
        try:
            await _orchestrate(snap, call_model, route_fn, q.put_nowait, max_steps, max_seconds)
        except Exception as exc:
            logger.exception("agent team failed")
            q.put_nowait({"type": "final", "provider": "fallback", "fallbackReason": f"agent_error {type(exc).__name__}",
                          "dispatches": [], "flags": [], "summary": "", "steps": 0, "agents": []})

    task = asyncio.create_task(guarded())
    try:
        while True:
            ev = await q.get()
            yield ev
            if ev.get("type") == "final":
                break
    finally:
        if not task.done():
            task.cancel()
