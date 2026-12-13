"""Gemini looks at a camera still and says whether it shows what the caller reported.

Used by the intel agent's check_cameras tool and by POST /api/cameras/vision. The stills are real Karachi traffic
frames (SATCS Karachi Traffic, Roboflow, CC BY 4.0). Each catalog camera is paired with one still, and that pairing is
a demo assignment, so the answer is reported as "the nearest camera still", never as proof of the incident.
"""
from __future__ import annotations

import json
import logging
import math
from pathlib import Path
from typing import Any

from . import camera_catalog, gemini

logger = logging.getLogger(__name__)
FRAMES = Path(__file__).resolve().parent.parent / "data" / "frames"
NEAREST_LIMIT_M = 3000.0

SYSTEM = ('You are the camera analyst of an emergency dispatch centre in Pakistan. You look at one street camera still. '
          'Say only what is visible. Reply with JSON only, {"sees":["short items"],'
          '"hazards":["fire"|"smoke"|"crash"|"flood"|"crowd"|"injured person"|"none"],'
          '"matches_report":"yes"|"no"|"unclear","traffic":"free"|"moderate"|"heavy"|"standstill","note":"one short sentence"}.')


def _dist_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6371000.0 * math.asin(min(1.0, math.sqrt(h)))


def pick_camera(lat: float, lon: float, camera_id: str | None = None) -> tuple[dict | None, bool]:
    """The named camera, else one whose cone covers the point, else the nearest within 3 km. Returns (camera, covers)."""
    try:
        cams = camera_catalog.load()
    except Exception:
        return None, False
    if camera_id:
        named = next((c for c in cams if c["id"] == camera_id), None)
        if named:
            return named, camera_catalog.covers(named, lat, lon, camera_catalog.DEFAULT_RADIUS_M)
    cover = camera_catalog.select_cameras(lat, lon, cams)
    if cover:
        return cover[0], True
    near = sorted(((round(_dist_m(lat, lon, c["lat"], c["lon"])), c) for c in cams), key=lambda t: t[0])
    if near and near[0][0] <= NEAREST_LIMIT_M:
        return {**near[0][1], "distance_m": near[0][0]}, False
    return None, False


async def look(lat: float, lon: float, incident_type: str | None = None, description: str | None = None,
               camera_id: str | None = None) -> dict[str, Any]:
    cam, covers = pick_camera(lat, lon, camera_id)
    if not cam:
        return {"camera": None, "note": "no camera within 3 km"}
    frame = FRAMES / f"{cam['id']}.jpg"
    base = {"camera": cam["id"], "camera_name": cam.get("label") or cam.get("name") or cam["id"], "distance_m": cam.get("distance_m"),
            "covers_scene": covers, "frame_source": "real Karachi traffic still, CC BY 4.0, demo pairing"}
    if not frame.exists():
        return {**base, "note": "camera has no still"}
    if not gemini.available():
        return {**base, "note": "vision unavailable, no Gemini key"}
    try:
        out = await gemini.agenerate_media_json(SYSTEM, json.dumps({"reported_incident": incident_type, "report": (description or "")[:300]}),
                                                frame.read_bytes(), "image/jpeg", max_tokens=300)
    except Exception as exc:
        logger.warning("camera vision failed, %s", exc)
        return {**base, "note": "vision call failed"}
    return {**base, "vision_model": out.pop("_model", None),
            "sees": [str(x)[:60] for x in (out.get("sees") or [])][:6],
            "hazards": _as_list(out.get("hazards"))[:4],
            "matches_report": out.get("matches_report") if out.get("matches_report") in ("yes", "no", "unclear") else "unclear",
            "traffic": out.get("traffic"), "note": str(out.get("note") or "")[:200]}


def _as_list(value) -> list[str]:
    """Gemini sometimes answers a list field with a plain string such as "none". Never split that into letters."""
    if isinstance(value, (list, tuple)):
        return [str(x) for x in value if str(x).strip()]
    text = str(value or "").strip()
    return [] if text.lower() in ("", "none", "n/a", "no", "null") else [text]
