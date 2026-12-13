"""Live hazard feeds. Real public data, no keys.

Rain and temperature come from Open-Meteo, earthquakes from USGS. Results are cached for ten minutes per place so a busy
console does not hammer either service. The assessment is a pure function so it can be tested without the network.
"""
from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx

TTL_S = 600
_cache: dict[str, tuple[float, dict[str, Any]]] = {}

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
USGS_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"

# Thresholds are starting priors for a dry coastal city, not an official warning scale.
RAIN_WATCH_MM_H, RAIN_WARN_MM_H = 4.0, 10.0
RAIN_WATCH_24H, RAIN_WARN_24H = 20.0, 50.0
HEAT_WATCH_C, HEAT_WARN_C = 39.0, 42.0
QUAKE_NOTICE_M, QUAKE_ALERT_M = 3.5, 4.5


async def fetch_json(url: str, params: dict[str, Any]) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=10.0) as c:
        r = await c.get(url, params=params)
        r.raise_for_status()
        return r.json()


def _hours(raw: dict[str, Any]) -> list[dict[str, Any]]:
    h = raw.get("hourly") or {}
    times, mm, temp = h.get("time") or [], h.get("precipitation") or [], h.get("temperature_2m") or []
    out = []
    for i, t in enumerate(times):
        out.append({"t": t, "mm": float(mm[i] or 0) if i < len(mm) else 0.0, "temp": float(temp[i]) if i < len(temp) and temp[i] is not None else None})
    return out


def _level(value: float, watch: float, warn: float) -> str:
    return "warning" if value >= warn else "watch" if value >= watch else "none"


def assess(hours: list[dict[str, Any]], quakes: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Alerts from the next 24 hours of forecast and the quakes of the last day. Pure."""
    alerts: list[dict[str, str]] = []
    window = hours[:24]
    if window:
        peak = max(window, key=lambda h: h["mm"])
        total = sum(h["mm"] for h in window)
        lvl = max((_level(peak["mm"], RAIN_WATCH_MM_H, RAIN_WARN_MM_H), _level(total, RAIN_WATCH_24H, RAIN_WARN_24H)), key=("none", "watch", "warning").index)
        if lvl != "none":
            alerts.append({"kind": "flood", "level": lvl, "text": f"Flood {lvl}. Up to {peak['mm']:.1f} mm an hour around {peak['t'][-5:]}, {total:.0f} mm over 24 hours."})
        temps = [h["temp"] for h in window if h["temp"] is not None]
        if temps:
            hot = _level(max(temps), HEAT_WATCH_C, HEAT_WARN_C)
            if hot != "none":
                alerts.append({"kind": "heat", "level": hot, "text": f"Heat {hot}. Highs near {max(temps):.0f} C in the next 24 hours."})
    if quakes:
        big = max(quakes, key=lambda q: q["mag"])
        lvl = "alert" if big["mag"] >= QUAKE_ALERT_M else "notice" if big["mag"] >= QUAKE_NOTICE_M else "none"
        if lvl != "none":
            alerts.append({"kind": "quake", "level": lvl, "text": f"Earthquake {lvl}. Magnitude {big['mag']:.1f}, {big['place']}."})
    return alerts


def _quakes(raw: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for f in raw.get("features") or []:
        p, g = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates") or [None, None]
        if p.get("mag") is None or g[0] is None:
            continue
        out.append({"mag": float(p["mag"]), "place": str(p.get("place") or ""), "time": datetime.fromtimestamp((p.get("time") or 0) / 1000, tz=timezone.utc).isoformat(), "lon": g[0], "lat": g[1]})
    return sorted(out, key=lambda q: q["time"], reverse=True)


async def current(lat: float, lon: float) -> dict[str, Any]:
    key = f"now:{lat:.2f}:{lon:.2f}"
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < TTL_S:
        return {**hit[1], "cached": True}
    errors: dict[str, str] = {}
    hours: list[dict[str, Any]] = []
    now_obs: dict[str, Any] = {}
    quakes: list[dict[str, Any]] = []
    try:
        raw = await fetch_json(FORECAST_URL, {"latitude": lat, "longitude": lon, "current": "temperature_2m,precipitation",
                                              "hourly": "precipitation,temperature_2m", "forecast_days": 2, "timezone": "auto"})
        hours = _hours(raw)
        c = raw.get("current") or {}
        now_obs = {"temp": c.get("temperature_2m"), "mm": c.get("precipitation"), "time": c.get("time")}
        # Start the window at the current hour so "next 24 hours" really is the future.
        if c.get("time"):
            cut = str(c["time"])[:13]
            hours = [h for h in hours if h["t"][:13] >= cut]
    except Exception as exc:  # the feed must never break the console
        errors["weather"] = str(exc)[:160]
    try:
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%S")
        raw_q = await fetch_json(USGS_URL, {"format": "geojson", "latitude": lat, "longitude": lon, "maxradiuskm": 500, "minmagnitude": 2.5,
                                            "starttime": since, "orderby": "time", "limit": 20})
        quakes = _quakes(raw_q)
    except Exception as exc:
        errors["quakes"] = str(exc)[:160]
    out = {"source": "Open-Meteo and USGS", "fetched_at": datetime.now(timezone.utc).isoformat(), "now": now_obs,
           "forecast": hours[:24], "quakes": quakes, "alerts": assess(hours, quakes), "errors": errors, "cached": False}
    if not errors or hours or quakes:
        _cache[key] = (time.monotonic(), out)
    return out


async def rain_on(lat: float, lon: float, day: date) -> dict[str, Any]:
    """Real hourly rain for one past day, from the Open-Meteo archive."""
    if day < date(1950, 1, 1) or day > datetime.now(timezone.utc).date():
        raise ValueError("date must be between 1950 and today")
    key = f"day:{lat:.2f}:{lon:.2f}:{day.isoformat()}"
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < 6 * TTL_S:
        return hit[1]
    raw = await fetch_json(ARCHIVE_URL, {"latitude": lat, "longitude": lon, "start_date": day.isoformat(), "end_date": day.isoformat(),
                                         "hourly": "precipitation,temperature_2m", "timezone": "auto"})
    hours = _hours(raw)
    total = sum(h["mm"] for h in hours)
    peak = max(hours, key=lambda h: h["mm"]) if hours else None
    out = {"source": "Open-Meteo archive", "date": day.isoformat(), "total_mm": round(total, 1), "peak_mm_h": round(peak["mm"], 1) if peak else 0.0,
           "peak_at": peak["t"] if peak else None, "hourly": hours}
    _cache[key] = (time.monotonic(), out)
    return out


def clear_cache() -> None:
    _cache.clear()


def describe(data: dict) -> str:
    """One line of live conditions for the dispatch agents."""
    now = data.get("now") or {}
    hours = data.get("forecast") or []
    peak = max((h.get("mm") or 0 for h in hours), default=0)
    bits = []
    if now.get("temp") is not None:
        bits.append(f"{round(float(now['temp']))} C")
    bits.append(f"rain now {float(now.get('mm') or 0):.1f} mm an hour")
    bits.append(f"next 24 hours peak {peak:.1f} mm an hour")
    alerts = [a.get("text") for a in data.get("alerts") or [] if a.get("text")]
    if alerts:
        bits.append("alerts, " + " ".join(alerts))
    return ", ".join(bits)
