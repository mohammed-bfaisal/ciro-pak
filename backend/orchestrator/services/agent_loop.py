"""Incident commander agent. A real tool-using loop on Gemini function calling.

The console sends a snapshot of the world (the incident, free units, other open incidents). The agent decides what it
needs to know, calls tools to find out (units, real road routes, nearby incidents, weather and traffic, cameras), then
dispatches units one call at a time. Every tool result goes back to the model, so it can change its mind, retry after a
refused dispatch, or hand the incident to a human.

Safety rules that do not depend on the model.
1. A dispatch is checked against the snapshot. Unknown, busy, wrong type or already used units are refused, and the
   refusal goes back to the model as a tool result.
2. At most MAX_STEPS model turns and MAX_SECONDS in total. Then the loop stops with what it has.
3. A verifier agent reviews the finished plan. Its concerns are shown, they never cancel the primary unit.
4. If the model is missing or fails, provider is "fallback" and the console uses its rules.

Each step is yielded as an event, so the console can show the trace live (server sent events).
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import time
from typing import Any, AsyncIterator, Awaitable, Callable

import httpx

from . import agents as role_agents
from . import gemini

logger = logging.getLogger(__name__)

MAX_STEPS = 10
MAX_SECONDS = 45.0
UNIT_TYPES = role_agents.UNIT_TYPES

ModelCall = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]

SYSTEM = (
    "You are CIRO, the incident commander agent of an emergency dispatch console in Pakistan. A new incident has come in. "
    "Work like an experienced dispatcher. Find out what you need with the tools, then dispatch units with dispatch_unit, "
    "one call per unit. Rules. "
    "1. Cover every planned need unless no free unit exists, then say so. You may add up to two extra units when the incident clearly needs them. "
    "2. Compare real road routes, not straight lines, before choosing between units. "
    "3. Check nearby open incidents. Do not strip the only nearby unit from a more severe incident when a slightly farther unit is free. "
    "4. If the report looks unreliable or dangerous for responders, still send the primary unit, and call request_human_review. "
    "5. Only use unit ids that tools returned. If a dispatch is refused, read why and fix it. "
    "6. Every tool has a why argument. Fill it with one short sentence of your reasoning, it is shown to the operator. "
    "7. When done, call finish with a two sentence summary for the operator. Be fast, the clock is running."
)

TOOLS = [{"functionDeclarations": [
    {"name": "find_units", "description": "Nearest free units of one type to the incident, by straight line distance. Returns id, callsign and km.",
     "parameters": {"type": "object", "properties": {
         "unit_type": {"type": "string", "enum": UNIT_TYPES}, "limit": {"type": "integer", "description": "1 to 5, default 3"},
         "why": {"type": "string"}}, "required": ["unit_type", "why"]}},
    {"name": "get_road_route", "description": "Real road route from a unit to the incident. Returns road km, ETA minutes and the routing provider.",
     "parameters": {"type": "object", "properties": {"unit_id": {"type": "string"}, "why": {"type": "string"}}, "required": ["unit_id", "why"]}},
    {"name": "check_nearby_incidents", "description": "Other open incidents near this one, with severity and distance.",
     "parameters": {"type": "object", "properties": {"radius_km": {"type": "number", "description": "default 6"}, "why": {"type": "string"}}, "required": ["why"]}},
    {"name": "get_conditions", "description": "Weather in the city and traffic congestion at the incident.",
     "parameters": {"type": "object", "properties": {"why": {"type": "string"}}, "required": ["why"]}},
    {"name": "check_cameras", "description": "Public cameras whose view covers the incident, and any camera verification result the console already has.",
     "parameters": {"type": "object", "properties": {"why": {"type": "string"}}, "required": ["why"]}},
    {"name": "dispatch_unit", "description": "Send one unit to the incident. Refused with a reason if the unit is unknown, busy, the wrong type or already sent.",
     "parameters": {"type": "object", "properties": {
         "unit_id": {"type": "string"}, "unit_type": {"type": "string", "enum": UNIT_TYPES}, "why": {"type": "string"}},
         "required": ["unit_id", "unit_type", "why"]}},
    {"name": "request_human_review", "description": "Flag the incident for the human operator, for example an unreliable report or a risk to responders.",
     "parameters": {"type": "object", "properties": {"why": {"type": "string"}}, "required": ["why"]}},
    {"name": "finish", "description": "End the response with a short summary for the operator.",
     "parameters": {"type": "object", "properties": {"summary": {"type": "string"}, "why": {"type": "string"}}, "required": ["summary"]}},
]}]


def _km(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lon - a_lon) / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def _f(x: Any, default: float | None = None) -> float | None:
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


class World:
    """The snapshot the console sent, plus what the agent has done to it in this run."""

    FREE = {"available", "idle", "free", "returning", None, ""}

    def __init__(self, snap: dict[str, Any]):
        inc = snap.get("incident") or {}
        self.incident = inc
        self.lat = _f(inc.get("lat"))
        self.lon = _f(inc.get("lon"))
        if self.lat is None or self.lon is None:
            raise ValueError("incident needs lat and lon")
        self.city = str(snap.get("city") or "karachi").lower()
        self.units: dict[str, dict[str, Any]] = {}
        for u in snap.get("units") or []:
            if isinstance(u, dict) and u.get("id") and _f(u.get("lat")) is not None and _f(u.get("lon")) is not None:
                self.units[str(u["id"])] = u
        self.open_incidents = [o for o in (snap.get("open_incidents") or []) if isinstance(o, dict) and o.get("id") != inc.get("id")]
        self.planned = [t for t in (snap.get("planned_needs") or []) if t in UNIT_TYPES]
        self.assigned_types = [t for t in (snap.get("assigned_types") or []) if t in UNIT_TYPES]
        self.verification = snap.get("verification")
        self.dispatched: list[dict[str, Any]] = []
        self.flags: list[str] = []
        self.routes: dict[str, dict[str, Any]] = {}
        self.summary = ""
        self.done = False

    def used(self) -> set[str]:
        return {d["unit_id"] for d in self.dispatched}

    def free(self, u: dict[str, Any]) -> bool:
        return str(u.get("status") or "").lower() in self.FREE and u["id"] not in self.used()

    def dist(self, u: dict[str, Any]) -> float:
        return _km(self.lat, self.lon, float(u["lat"]), float(u["lon"]))


RouteFn = Callable[[float, float, float, float], Awaitable[dict[str, Any]]]


async def _default_route(fl: float, fa: float, tl: float, ta: float) -> dict[str, Any]:
    from .proxy_routes import get_route
    return await get_route(fl, fa, tl, ta)


async def run_tool(w: World, name: str, args: dict[str, Any], route_fn: RouteFn = _default_route) -> dict[str, Any]:
    """Executes one tool call against the world. Always returns a dict, errors included, so the model can react."""
    if name == "find_units":
        t = args.get("unit_type")
        if t not in UNIT_TYPES:
            return {"error": f"unknown unit_type, use one of {UNIT_TYPES}"}
        lim = max(1, min(5, int(_f(args.get("limit"), 3) or 3)))
        pool = sorted((u for u in w.units.values() if u.get("type") == t and w.free(u)), key=w.dist)[:lim]
        return {"unit_type": t, "units": [{"id": u["id"], "callsign": u.get("callsign") or u["id"], "straight_km": round(w.dist(u), 2)} for u in pool],
                "note": "none free" if not pool else ""}
    if name == "get_road_route":
        u = w.units.get(str(args.get("unit_id")))
        if not u:
            return {"error": "unknown unit_id, get ids from find_units"}
        r = await route_fn(float(u["lon"]), float(u["lat"]), w.lon, w.lat)
        w.routes[u["id"]] = r
        return {"unit_id": u["id"], "road_km": round((r.get("distanceMeters") or 0) / 1000, 2), "eta_min": r.get("etaMinutes"),
                "provider": r.get("provider"), "traffic_delay_min": round((r.get("trafficDelaySeconds") or 0) / 60, 1)}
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
        return {"radius_km": rad, "incidents": near[:6]}
    if name == "get_conditions":
        from .proxy_routes import CITIES, get_weather, simulated_traffic
        city = w.city if w.city in CITIES else "karachi"
        try:
            wx = await asyncio.wait_for(get_weather(city), 6)
            weather = {"text": wx.get("content"), "provider": (wx.get("rawData") or {}).get("provider")}
        except Exception:
            weather = {"text": "unavailable"}
        tr = simulated_traffic(w.lat, w.lon)
        return {"weather": weather, "traffic": {"congestion": tr["congestionLevel"], "speed_kmh": tr["currentSpeed"], "provider": tr["provider"]}}
    if name == "check_cameras":
        from . import camera_catalog
        try:
            cams = camera_catalog.select_cameras(w.lat, w.lon, camera_catalog.load())
        except Exception:
            cams = []
        return {"cameras": [{"id": c["id"], "name": c.get("name"), "distance_m": c.get("distance_m")} for c in cams],
                "verification": w.verification or "no camera verification yet"}
    if name == "dispatch_unit":
        uid, t = str(args.get("unit_id")), args.get("unit_type")
        u = w.units.get(uid)
        if not u:
            return {"ok": False, "error": "unknown unit_id, call find_units first"}
        if uid in w.used():
            return {"ok": False, "error": "already dispatched in this response"}
        if not w.free(u):
            return {"ok": False, "error": f"unit is {u.get('status')}, not free"}
        if u.get("type") != t:
            return {"ok": False, "error": f"unit is a {u.get('type')}, not a {t}"}
        if len(w.dispatched) >= 6:
            return {"ok": False, "error": "six units already sent, that is the limit for one incident"}
        r = w.routes.get(uid)
        d = {"unit_id": uid, "unit_type": t, "callsign": u.get("callsign") or uid, "why": str(args.get("why") or "")[:240],
             "straight_km": round(w.dist(u), 2),
             "road_km": round((r.get("distanceMeters") or 0) / 1000, 2) if r else None, "eta_min": r.get("etaMinutes") if r else None,
             "coords": r.get("coords") if r else None}
        w.dispatched.append(d)
        covered = set(w.assigned_types) | {x["unit_type"] for x in w.dispatched}
        return {"ok": True, "unit_id": uid, "still_uncovered": [p for p in w.planned if p not in covered]}
    if name == "request_human_review":
        w.flags.append(str(args.get("why") or "agent asked for review")[:240])
        return {"ok": True, "note": "operator notified"}
    if name == "finish":
        w.summary = str(args.get("summary") or "")[:500]
        w.done = True
        return {"ok": True}
    return {"error": f"unknown tool {name}"}


async def _gemini_call(body: dict[str, Any]) -> dict[str, Any]:
    key = gemini.api_key()
    model = (os.getenv("GEMINI_AGENT_MODEL") or gemini.model_name()).strip()
    async with httpx.AsyncClient(timeout=20.0) as c:
        r = await c.post(f"{gemini.GEMINI_BASE}/{model}:generateContent", headers={"x-goog-api-key": key, "Content-Type": "application/json"}, json=body)
        r.raise_for_status()
        return r.json()


def _brief(w: World) -> str:
    i = w.incident
    return json.dumps({
        "incident": {"id": i.get("id"), "type": i.get("type"), "severity": i.get("severity"), "place": i.get("place"),
                     "description": i.get("description"), "hazards": i.get("hazards"), "credibility": i.get("credibility")},
        "planned_needs": w.planned, "already_assigned_types": w.assigned_types, "city": w.city,
        "free_units_known": len([u for u in w.units.values() if w.free(u)]),
    }, ensure_ascii=False)


def _summ(result: dict[str, Any]) -> dict[str, Any]:
    """Short form of a tool result for the trace. Route coordinates are dropped."""
    return {k: v for k, v in result.items() if k != "coords"}


async def respond(snap: dict[str, Any], call_model: ModelCall | None = None, route_fn: RouteFn = _default_route,
                  max_steps: int = MAX_STEPS, max_seconds: float = MAX_SECONDS) -> AsyncIterator[dict[str, Any]]:
    """Runs the commander loop and yields trace events. The last event is always type final."""
    t0 = time.monotonic()
    try:
        w = World(snap)
    except ValueError as exc:
        yield {"type": "final", "provider": "fallback", "fallbackReason": str(exc), "dispatches": [], "flags": [], "summary": "", "steps": 0}
        return
    if call_model is None:
        if not gemini.available():
            yield {"type": "final", "provider": "fallback", "fallbackReason": "gemini_key_missing", "dispatches": [], "flags": [], "summary": "", "steps": 0}
            return
        call_model = _gemini_call
    model = (os.getenv("GEMINI_AGENT_MODEL") or gemini.model_name()).strip()
    yield {"type": "start", "model": model, "incident": w.incident.get("id"), "planned": w.planned}
    contents: list[dict[str, Any]] = [{"role": "user", "parts": [{"text": _brief(w)}]}]
    steps, failed, nudged = 0, None, False
    while not w.done and steps < max_steps:
        if time.monotonic() - t0 > max_seconds:
            yield {"type": "note", "text": "Time limit reached, stopping with the units already chosen."}
            break
        steps += 1
        body = {"systemInstruction": {"parts": [{"text": SYSTEM}]}, "contents": contents, "tools": TOOLS,
                "toolConfig": {"functionCallingConfig": {"mode": "ANY"}},
                "generationConfig": {"temperature": 0.2, "maxOutputTokens": 800}}
        try:
            data = await asyncio.wait_for(call_model(body), timeout=max(3.0, max_seconds - (time.monotonic() - t0)))
        except Exception as exc:
            logger.warning("commander agent model call failed, %s", exc)
            failed = "gemini_unavailable"
            break
        cand = (data.get("candidates") or [{}])[0]
        content = cand.get("content") or {}
        parts = content.get("parts") or []
        calls = [p["functionCall"] for p in parts if isinstance(p, dict) and p.get("functionCall")]
        for p in parts:
            if isinstance(p, dict) and p.get("text") and not p.get("thought"):
                yield {"type": "thought", "text": p["text"].strip()[:400]}
        if not calls:
            if nudged:
                w.summary = w.summary or " ".join(p.get("text", "") for p in parts if isinstance(p, dict))[:500]
                break
            nudged = True
            contents.append({"role": "model", "parts": parts or [{"text": "..."}]})
            contents.append({"role": "user", "parts": [{"text": "Use the tools. Dispatch with dispatch_unit, then call finish."}]})
            continue
        contents.append({"role": "model", "parts": parts})
        replies = []
        for fc in calls:
            name, args = fc.get("name", ""), fc.get("args") or {}
            yield {"type": "tool_call", "step": steps, "name": name, "args": {k: v for k, v in args.items() if k != "why"}, "why": str(args.get("why") or "")[:240]}
            try:
                res = await run_tool(w, name, args, route_fn)
            except Exception as exc:
                logger.warning("tool %s failed, %s", name, exc)
                res = {"error": f"tool failed, {type(exc).__name__}"}
            yield {"type": "tool_result", "step": steps, "name": name, "result": _summ(res)}
            if name == "dispatch_unit" and res.get("ok"):
                yield {"type": "dispatch", **_summ(w.dispatched[-1])}
            if name == "request_human_review":
                yield {"type": "flag", "text": w.flags[-1]}
            fr: dict[str, Any] = {"name": name, "response": {"result": _summ(res)}}
            if fc.get("id"):
                fr["id"] = fc["id"]
            replies.append({"functionResponse": fr})
        contents.append({"role": "user", "parts": replies})
    if failed and not w.dispatched:
        yield {"type": "final", "provider": "fallback", "fallbackReason": failed, "dispatches": [], "flags": w.flags, "summary": "", "steps": steps}
        return
    covered = set(w.assigned_types) | {d["unit_type"] for d in w.dispatched}
    uncovered = [p for p in w.planned if p not in covered]
    # Verifier agent. A second model reviews the plan. Advisory only.
    verdict: dict[str, Any] = {"approve": True, "concerns": [], "provider": "local"}
    if w.dispatched:
        if call_model is _gemini_call:
            v = await role_agents.run("verifier", {"incident": {k: w.incident.get(k) for k in ("type", "severity", "place")},
                                                    "plan": [{"type": d["unit_type"], "callsign": d["callsign"], "road_km": d["road_km"]} for d in w.dispatched],
                                                    "uncovered": uncovered})
            if v.get("provider") == "gemini":
                verdict = {"approve": v.get("approve", True), "concerns": v.get("concerns", []), "provider": "gemini"}
        if uncovered:
            verdict["concerns"] = list(verdict["concerns"]) + [f"no unit sent for {', '.join(uncovered)}"]
        yield {"type": "verifier", **verdict}
    yield {"type": "final", "provider": "gemini" if call_model is _gemini_call else "agent", "model": model,
           "dispatches": w.dispatched, "flags": w.flags, "uncovered": uncovered, "verifier": verdict,
           "summary": w.summary or (f"Sent {', '.join(d['callsign'] for d in w.dispatched)}." if w.dispatched else "No unit sent."),
           "steps": steps, "seconds": round(time.monotonic() - t0, 1), "partial": bool(failed)}
