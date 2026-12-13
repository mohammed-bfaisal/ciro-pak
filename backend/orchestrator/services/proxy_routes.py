"""Routes, weather, traffic and the OpenRouter proxy, ported from the Node service (T-08, ADR-004).

Same URLs and JSON shapes as backend/src so the web client only changes its base URL.
Google Routes is not ported (zero budget). Routing uses OSRM and traffic is simulated.
"""
from __future__ import annotations

import math
import os
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Body, File, Form, HTTPException, UploadFile

from . import agents as gemini_agents, gemini

import logging
logger = logging.getLogger(__name__)
OSRM_BASE_URL = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")
OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"

# label, [lng, lat], OpenWeather query, scenario title
CITIES: dict[str, tuple[str, tuple[float, float], str, str]] = {
    "karachi": ("Karachi", (67.0011, 24.8607), "Karachi,PK", "Flood breach and heat emergency"),
    "islamabad": ("Islamabad", (73.0479, 33.6844), "Islamabad,PK", "Sinkhole and respiratory emergency"),
    "lahore": ("Lahore", (74.3587, 31.5204), "Lahore,PK", "Smog emergency and protest escalation"),
    "rawalpindi": ("Rawalpindi", (73.0679, 33.6007), "Rawalpindi,PK", "Nullah flood and gas rupture"),
    "faisalabad": ("Faisalabad", (73.1350, 31.4504), "Faisalabad,PK", "Chemical spill and heat power outage"),
    "multan": ("Multan", (71.5249, 30.1575), "Multan,PK", "Extreme heat and underpass collapse"),
    "gujranwala": ("Gujranwala", (74.1945, 32.1877), "Gujranwala,PK", "Factory fire and water contamination"),
    "sialkot": ("Sialkot", (74.5229, 32.4945), "Sialkot,PK", "Flash flood and industrial effluent"),
    "bahawalpur": ("Bahawalpur", (71.6836, 29.3956), "Bahawalpur,PK", "Sandstorm and hospital overload"),
    "sargodha": ("Sargodha", (72.6748, 32.0830), "Sargodha,PK", "Canal breach and crop emergency"),
    "peshawar": ("Peshawar", (71.5249, 34.0150), "Peshawar,PK", "Crowd surge and Kabul River flooding"),
    "abbottabad": ("Abbottabad", (73.2117, 34.1463), "Abbottabad,PK", "Tremors and highway landslide"),
    "quetta": ("Quetta", (66.9750, 30.1798), "Quetta,PK", "Earthquake and winter road closure"),
    "gwadar": ("Gwadar", (62.3254, 25.1216), "Gwadar,PK", "Cyclone evacuation and tanker shortage"),
    "hyderabad": ("Hyderabad", (68.3578, 25.3960), "Hyderabad,PK", "Industrial fire and drainage failure"),
    "sukkur": ("Sukkur", (68.8570, 27.7052), "Sukkur,PK", "Indus surge and heat hospital crisis"),
}

FALLBACK_TEXT = (
    "AI briefing unavailable from the hosted provider. Use the current signal feed, crisis severity, "
    "route ETA, and resource status shown in CIRO to continue dispatch decisions."
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# ── routing ──────────────────────────────────────────────────────────────────
ROUTE_CACHE_TTL_S = 600.0
ROUTE_CACHE_MAX = 512
ESTIMATE_SPEED_MPS = 8.0  # ASSUMPTION, about 29 km/h urban average, used only when OSRM is unreachable
_route_cache: dict[tuple[float, float, float, float], tuple[float, dict[str, Any]]] = {}


def _haversine_m(a_lng: float, a_lat: float, b_lng: float, b_lat: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def estimate_route(from_lng: float, from_lat: float, to_lng: float, to_lat: float) -> dict[str, Any]:
    """Straight line with a speed guess. Always labelled an estimate so the console can say so (AT-09)."""
    d = _haversine_m(from_lng, from_lat, to_lng, to_lat)
    secs = max(1, math.ceil(d / ESTIMATE_SPEED_MPS))
    return {
        "coords": [[from_lng, from_lat], [to_lng, to_lat]],
        "etaSeconds": secs, "etaMinutes": max(1, math.ceil(secs / 60)), "distanceMeters": round(d),
        "provider": "estimate", "estimate": True, "fallbackReason": "osrm_unreachable",
    }


async def google_route(from_lng: float, from_lat: float, to_lng: float, to_lat: float) -> dict[str, Any] | None:
    """Google Routes API with live traffic. Used when GOOGLE_MAPS_API_KEY is set, OSRM answers otherwise."""
    key = (os.getenv("GOOGLE_MAPS_API_KEY") or "").strip()
    if not key:
        return None
    body = {
        "origin": {"location": {"latLng": {"latitude": from_lat, "longitude": from_lng}}},
        "destination": {"location": {"latLng": {"latitude": to_lat, "longitude": to_lng}}},
        "travelMode": "DRIVE", "routingPreference": "TRAFFIC_AWARE", "polylineEncoding": "GEO_JSON_LINESTRING",
    }
    headers = {"X-Goog-Api-Key": key, "Content-Type": "application/json",
               "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.geoJsonLinestring"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as c:
            r = await c.post("https://routes.googleapis.com/directions/v2:computeRoutes", headers=headers, json=body)
            if r.status_code == 403:
                logger.warning("google routes traffic-aware refused, retrying without traffic")
                body["routingPreference"] = "TRAFFIC_UNAWARE"
                r = await c.post("https://routes.googleapis.com/directions/v2:computeRoutes", headers=headers, json=body)
            if r.status_code >= 400:
                logger.warning("google routes failed %s %s", r.status_code, r.text[:300].replace(key, "<key>"))
                return None
            route = (r.json().get("routes") or [None])[0]
        if not route:
            return None
        secs = max(1, math.ceil(float(str(route["duration"]).rstrip("s"))))
        free = max(1, math.ceil(float(str(route.get("staticDuration", route["duration"])).rstrip("s"))))
        return {"coords": route["polyline"]["geoJsonLinestring"]["coordinates"], "etaSeconds": secs, "etaMinutes": max(1, math.ceil(secs / 60)),
                "distanceMeters": route.get("distanceMeters"), "provider": "google", "trafficDelaySeconds": max(0, secs - free), "freeFlowEtaSeconds": free}
    except Exception as exc:
        logger.warning("google routes error %s", str(exc).replace(key, "<key>")[:200])
        return None


async def get_route(from_lng: float, from_lat: float, to_lng: float, to_lat: float, now: float | None = None) -> dict[str, Any]:
    import time

    t = time.monotonic() if now is None else now
    key = (round(from_lng, 4), round(from_lat, 4), round(to_lng, 4), round(to_lat, 4))
    hit = _route_cache.get(key)
    if hit and t - hit[0] < ROUTE_CACHE_TTL_S:
        return hit[1]
    g = await google_route(from_lng, from_lat, to_lng, to_lat)
    if g:
        _route_cache[key] = (t, g)
        return g
    url = f"{OSRM_BASE_URL}/route/v1/driving/{from_lng},{from_lat};{to_lng},{to_lat}?overview=full&geometries=geojson"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            data = resp.json()
        if data.get("code") != "Ok" or not data.get("routes"):
            raise ValueError("no route")
        r = data["routes"][0]
        route = {
            "coords": r["geometry"]["coordinates"],
            "etaSeconds": max(1, math.ceil(r["duration"])),
            "etaMinutes": max(1, math.ceil(r["duration"] / 60)),
            "distanceMeters": r.get("distance"),
            "provider": "osrm", "estimate": False,
        }
    except Exception:
        return estimate_route(from_lng, from_lat, to_lng, to_lat)  # not cached, OSRM may come back
    if len(_route_cache) >= ROUTE_CACHE_MAX:
        _route_cache.pop(next(iter(_route_cache)))
    _route_cache[key] = (t, route)
    return route


# ── weather ──────────────────────────────────────────────────────────────────
def mock_weather(city: str, reason: str) -> dict[str, Any]:
    label, (lng, lat), _q, scenario = CITIES[city]
    if city == "karachi":
        return {
            "id": "weather-karachi-mock", "source": "weather",
            "content": "Heavy rainfall alert - Karachi. 38mm/hr. Flash flood watch active. Humidity 89%. Temperature 34C.",
            "location": {"lat": lat, "lng": lng, "label": "Karachi"}, "timestamp": _now(),
            "credibilityScore": 0.85, "urgencyScore": 0.75, "isFlagged": False,
            "rawData": {"provider": "OpenWeatherMap mock", "fallbackReason": reason, "rain_mm_hr": 38, "humidity": 89, "temp": 34},
        }
    return {
        "id": f"weather-{city}-mock", "source": "weather",
        "content": f"{label}: Weather feed indicates localized risk for {scenario}. Mock conditions used when API is unavailable.",
        "location": {"lat": lat, "lng": lng, "label": label}, "timestamp": _now(),
        "credibilityScore": 0.85, "urgencyScore": 0.55, "isFlagged": False,
        "rawData": {"provider": "OpenWeatherMap mock", "fallbackReason": reason, "city": city, "scenario": scenario},
    }


async def get_weather(city: str) -> dict[str, Any]:
    key = (os.getenv("WEATHER_API_KEY") or "").strip()
    if not key:
        return mock_weather(city, "weather_key_missing")
    label, (lng, lat), query, _s = CITIES[city]
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get("https://api.openweathermap.org/data/2.5/weather",
                                    params={"q": query, "appid": key, "units": "metric"})
            resp.raise_for_status()
            d = resp.json()
    except Exception:
        return mock_weather(city, "weather_provider_unavailable")
    temp = float((d.get("main") or {}).get("temp", 30))
    humidity = float((d.get("main") or {}).get("humidity", 55))
    rain = float((d.get("rain") or {}).get("1h", 0))
    desc = ((d.get("weather") or [{}])[0]).get("description") or "weather conditions unavailable"
    heat = "Extreme heat warning." if temp > 40 else ""
    rainw = "Heavy rainfall alert." if rain > 10 else ""
    return {
        "id": f"weather-{city}-live", "source": "weather",
        "content": f"{desc}, {round(temp)}C, humidity {round(humidity)}%. {heat} {rainw}".strip(),
        "location": {"lat": lat, "lng": lng, "label": label}, "timestamp": _now(),
        "credibilityScore": 0.85,
        "urgencyScore": min(1.0, max(0.0, (temp - 30) / 20 + rain / 50)),
        "isFlagged": False,
        "rawData": {"provider": "OpenWeatherMap", "temp": temp, "humidity": humidity, "rainMmHr": rain, "description": desc},
    }


# ── traffic (simulated, deterministic) ───────────────────────────────────────
def congestion_from_speeds(current: float, free_flow: float, road_closure: bool = False) -> str:
    if road_closure or current <= 5:
        return "standstill"
    ratio = current / max(1.0, free_flow)
    if ratio >= 0.75:
        return "free"
    if ratio >= 0.45:
        return "moderate"
    return "heavy"


def simulated_traffic(lat: float, lng: float) -> dict[str, Any]:
    seed = abs(math.sin(lat * 17.91 + lng * 11.37))
    free_flow = 46
    current = max(4, round(free_flow * (0.25 + seed * 0.7)))
    return {
        "lat": lat, "lng": lng,
        "congestionLevel": congestion_from_speeds(current, free_flow),
        "currentSpeed": current, "freeFlowSpeed": free_flow, "provider": "simulated",
        "updatedAt": _now(), "fallbackReason": "google_maps_key_missing",
        "rawData": {"deterministicSeed": round(seed, 4)},
    }


# ── OpenRouter proxy ─────────────────────────────────────────────────────────
def _clean_text(value: Any, code: str, max_len: int) -> str:
    if not isinstance(value, str):
        raise HTTPException(400, {"error": code, "message": f"{code} must be a string"})
    cleaned = value.strip()
    if not cleaned:
        raise HTTPException(400, {"error": code, "message": f"{code} is required"})
    if len(cleaned) > max_len:
        raise HTTPException(400, {"error": code, "message": f"{code} must be {max_len} characters or fewer"})
    return cleaned


async def openrouter_chat(body: dict[str, Any]) -> dict[str, Any]:
    default_model = (os.getenv("OPENROUTER_MODEL") or "openrouter/free").strip()
    allowed = [m.strip() for m in (os.getenv("OPENROUTER_ALLOWED_MODELS") or default_model).split(",") if m.strip()] or [default_model]
    max_tokens_env = min(int(os.getenv("OPENROUTER_MAX_TOKENS", "240") or 240), 1000)
    prompt = _clean_text(body.get("prompt"), "prompt", 4000)
    system = None if body.get("systemPrompt") is None else _clean_text(body.get("systemPrompt"), "system_prompt", 1200)
    requested = body.get("model")
    model = requested.strip() if isinstance(requested, str) and requested.strip() else default_model
    if model not in allowed:
        raise HTTPException(400, {"error": "model_not_allowed", "message": "model is not allowed for this deployment"})
    rt = body.get("maxTokens")
    max_tokens = min(max(int(rt) if isinstance(rt, (int, float)) and math.isfinite(rt) else max_tokens_env, 16), max_tokens_env)
    t = body.get("temperature")
    temperature = min(max(float(t), 0.0), 1.0) if isinstance(t, (int, float)) and math.isfinite(t) else 0.3

    def fallback(reason: str) -> dict[str, Any]:
        return {"provider": "fallback", "model": model, "fallbackReason": reason, "content": FALLBACK_TEXT}

    key = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    if not key:
        return fallback("openrouter_key_missing")
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
               "X-OpenRouter-Title": os.getenv("OPENROUTER_APP_TITLE") or "CIRO"}
    if os.getenv("OPENROUTER_SITE_URL"):
        headers["HTTP-Referer"] = os.environ["OPENROUTER_SITE_URL"]
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(OPENROUTER_CHAT_URL, headers=headers, json={
                "model": model,
                "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}],
                "max_tokens": max_tokens, "temperature": temperature, "stream": False,
            })
            resp.raise_for_status()
            data = resp.json()
        content = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
    except Exception:
        return fallback("openrouter_unavailable")
    if not content:
        return fallback("openrouter_unavailable")
    u = data.get("usage") or {}
    return {"provider": "openrouter", "model": data.get("model") or model, "content": content,
            "usage": {"promptTokens": u.get("prompt_tokens"), "completionTokens": u.get("completion_tokens"),
                      "totalTokens": u.get("total_tokens")}}


def _brief_llm(snap: Any) -> dict[str, Any]:
    import dataclasses
    out = gemini.generate_json("Write a 3 sentence situation brief for an emergency dispatcher. Use only numbers present in the data. "
                               "Reply with JSON only, {\"sentences\":[s1,s2,s3]}, each under 200 characters.", __import__("json").dumps(dataclasses.asdict(snap)))
    out["generated_by"] = "gemini"
    return out


def _coach_llm(summary: dict[str, Any]) -> dict[str, Any]:
    out = gemini.generate_json("Give 3 short coaching lines to a dispatcher from their shift log. Use only numbers present in the log. "
                               "Reply with JSON only, {\"lines\":[l1,l2,l3]}.", __import__("json").dumps(summary))
    out["generated_by"] = "gemini"
    return out


def _extract_llm(transcript: str) -> dict[str, Any]:
    return gemini.generate_json("Extract incident facts from an emergency call transcript in English, Urdu or Roman Urdu. Only facts stated in the "
                                "transcript. Reply with JSON only using keys type, location, injured, hazards, each {\"value\":str,\"confidence\":0..1} or null.", transcript)


async def _store_run(body: dict[str, Any], trace: list[dict[str, Any]], final: dict[str, Any]) -> str:
    """Saves one finished agent team response. Never raises."""
    import uuid
    from . import firestore_sink
    inc = body.get("incident") or {}
    run = {
        "run_id": f"{_now().replace(':', '').replace('-', '')[:15]}-{uuid.uuid4().hex[:6]}",
        "finished_at": _now(), "city": body.get("city"),
        "incident": {k: inc.get(k) for k in ("id", "type", "severity", "place", "lat", "lon")},
        "agents": final.get("agents"), "model": final.get("model"), "seconds": final.get("seconds"), "summary": final.get("summary"),
        "dispatches": [{k: d.get(k) for k in ("unit_id", "unit_type", "callsign", "road_km", "eta_min", "why")} for d in final.get("dispatches") or []],
        "verifier": final.get("verifier"), "flags": final.get("flags"), "uncovered": final.get("uncovered"),
        "trace": trace[:120],
    }
    from . import bigquery_sink
    try:
        where = await firestore_sink.save_agent_run(run)
    except Exception:
        where = "memory"
    if await bigquery_sink.save_run(run):
        where += "+bigquery"
    return where


def build_router() -> APIRouter:
    router = APIRouter()

    @router.get("/api/route")
    async def route(fromLng: float, fromLat: float, toLng: float, toLat: float) -> dict[str, Any]:
        if not all(map(math.isfinite, (fromLng, fromLat, toLng, toLat))):
            raise HTTPException(400, {"error": "invalid_coordinates"})
        result = await get_route(fromLng, fromLat, toLng, toLat)
        if result is None:
            raise HTTPException(503, {"error": "route_unavailable"})
        return result

    @router.get("/api/weather/{city}")
    async def weather(city: str) -> dict[str, Any]:
        if city not in CITIES:
            raise HTTPException(400, {"error": "unknown_city"})
        return await get_weather(city)

    @router.get("/api/traffic/flow")
    async def traffic(lat: float, lng: float) -> dict[str, Any]:
        if not (math.isfinite(lat) and math.isfinite(lng)):
            raise HTTPException(400, {"error": "invalid_coordinates"})
        return simulated_traffic(lat, lng)

    @router.post("/api/agents/{role}")
    async def agent(role: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if role not in gemini_agents.SYSTEM:
            raise HTTPException(404, {"error": "unknown_agent"})
        return await gemini_agents.run(role, body)

    @router.post("/api/agent/respond")
    async def agent_respond(body: dict[str, Any] = Body(...)):
        """Incident commander agent. Streams its trace as server sent events, one JSON event per line."""
        import json as _json
        from fastapi.responses import StreamingResponse
        from . import agent_loop

        async def stream():
            trace: list[dict[str, Any]] = []
            try:
                async for ev in agent_loop.respond(body):
                    if ev.get("type") == "final" and ev.get("provider") != "fallback":
                        ev["stored_in"] = await _store_run(body, trace, ev)
                    else:
                        trace.append({k: v for k, v in ev.items() if k not in ("coords",)})
                    yield f"data: {_json.dumps(ev, ensure_ascii=False)}\n\n"
            except Exception as exc:  # never leave the console waiting
                logger.warning("agent stream failed, %s", exc)
                yield "data: " + _json.dumps({"type": "final", "provider": "fallback", "fallbackReason": "agent_error", "dispatches": [], "flags": []}) + "\n\n"
        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @router.get("/api/agent/runs")
    async def agent_runs(limit: int = 10) -> dict[str, Any]:
        """The last agent team decisions, with every step, from Firestore when it is on."""
        from . import firestore_sink
        return await firestore_sink.recent_runs(max(1, min(50, limit)))

    @router.post("/api/report/voice")
    async def voice_report(file: UploadFile = File(...), city: str = Form("karachi")) -> dict[str, Any]:
        """A spoken emergency report. Gemini transcribes it and extracts the incident, the gazetteer finds the place."""
        from . import voice_report as vr
        data = await file.read()
        return await vr.analyse(data, file.content_type or "audio/webm", (city or "karachi").lower())

    @router.post("/api/cameras/vision")
    async def camera_vision_route(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        """Gemini looks at the still of the camera nearest a point and says what it sees."""
        from . import camera_vision
        try:
            lat, lon = float(body["lat"]), float(body["lon"])
        except (KeyError, TypeError, ValueError):
            raise HTTPException(400, {"error": "lat and lon are required"})
        return await camera_vision.look(lat, lon, body.get("type"), body.get("description"), body.get("camera_id"))

    @router.get("/api/agents/gemma")
    async def gemma_check() -> dict[str, Any]:
        """Confirms the Gemma fallback model answers on this deployment's key."""
        import time as _t
        if not gemini.available():
            return {"gemma": False, "reason": "gemini_key_missing"}
        t0 = _t.monotonic()
        try:
            async with httpx.AsyncClient(timeout=20.0) as c:
                out = await gemini.call_gemma(c, "You check that you are reachable.", 'Reply with the JSON {"ok": true}', 64, 0.0)
            return {"gemma": bool(out.get("ok")), "model": out.get("_model"), "ms": round((_t.monotonic() - t0) * 1000)}
        except Exception as exc:
            return {"gemma": False, "candidates": gemini._gemma_candidates[:6], "error": str(exc)[:300]}

    @router.get("/api/analytics")
    async def analytics() -> dict[str, Any]:
        """Agent performance over the last 30 days, computed in BigQuery."""
        from . import bigquery_sink
        return await bigquery_sink.analytics()

    @router.get("/api/hazards")
    async def hazards_now(lat: float = 24.8607, lon: float = 67.0011) -> dict[str, Any]:
        """Real rain, temperature and earthquake data for a place, with the alerts it implies."""
        from . import hazards
        return await hazards.current(max(-90.0, min(90.0, lat)), max(-180.0, min(180.0, lon)))

    @router.get("/api/hazards/rain")
    async def hazards_rain(date: str, lat: float = 24.8607, lon: float = 67.0011) -> dict[str, Any]:
        """Real hourly rain for one past day from the Open-Meteo archive."""
        from datetime import date as _date
        from . import hazards
        try:
            day = _date.fromisoformat(date)
            return await hazards.rain_on(max(-90.0, min(90.0, lat)), max(-180.0, min(180.0, lon)), day)
        except ValueError as exc:
            raise HTTPException(400, {"error": str(exc)})
        except Exception as exc:
            raise HTTPException(502, {"error": "rain archive unavailable", "detail": str(exc)[:160]})

    @router.get("/api/version")
    async def version() -> dict[str, Any]:
        """Which commit and which host answered. The parity check compares this across deployments."""
        sha = (os.getenv("GIT_SHA") or os.getenv("VERCEL_GIT_COMMIT_SHA") or "unknown").strip()[:7]
        host = "vercel" if os.getenv("VERCEL") else ("cloud-run" if os.getenv("K_SERVICE") else "local")
        return {"sha": sha, "host": host}

    @router.get("/api/storage")
    async def storage_status():
        from . import bigquery_sink, firestore_sink
        return {**firestore_sink.status(), **bigquery_sink.status()}

    @router.get("/api/agents")
    async def agent_status() -> dict[str, Any]:
        return {"gemini": gemini.available(), "model": gemini.model_name(), "roles": list(gemini_agents.SYSTEM),
                "commander": {"endpoint": "/api/agent/respond", "model": (os.getenv("GEMINI_AGENT_MODEL") or gemini.model_name()).strip(), "tools": [t["name"] for t in __import__("orchestrator.services.agent_loop", fromlist=["COMMANDER_TOOLS"]).COMMANDER_TOOLS],
                              "agents": ["commander", "intel", "specialist per unit type", "verifier"]}}

    @router.post("/api/brief")
    def brief(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        from .brief import Snapshot, BriefService
        try:
            snap = Snapshot(**{k: body[k] for k in Snapshot.__dataclass_fields__ if k in body})
        except TypeError:
            raise HTTPException(400, {"error": "invalid_snapshot"})
        return BriefService(llm=_brief_llm if gemini.available() else None).get(snap)

    @router.post("/api/coach")
    def coach_route(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        from .coach import coach
        return coach(body, llm=_coach_llm if gemini.available() else None)

    @router.post("/api/extract")
    def extract_route(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        from .extractor import extract
        text = _clean_text(body.get("transcript"), "transcript", 4000)
        return extract(text, llm=_extract_llm if gemini.available() else None)

    @router.post("/api/openrouter/chat")
    async def chat(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        return await openrouter_chat(body)

    return router
