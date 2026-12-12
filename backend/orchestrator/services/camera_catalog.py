"""Camera catalog and view cone selection (spec 7.2 and 7.3, tasks T-30 and T-33). Pure."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data" / "cameras.json"
MAX_CAMERAS = 3
DEFAULT_RADIUS_M = 600.0   # ASSUMPTION, tune on real clips in T-33
HALF_CONE_DEG = 45.0


def load(path: Path = DATA) -> list[dict]:
    """FR-CAM-001. Cameras without a licence are dropped here, so nothing downstream can show or sample them."""
    cams = json.loads(path.read_text(encoding="utf-8"))["cameras"]
    cams = [c for c in cams if str(c.get("licence", "")).strip()]
    return [apply_phone_override(c) for c in cams]


def apply_phone_override(cam: dict) -> dict:
    """T-37. The phone camera takes its snapshot url from CIRO_PHONE_CAM_URL and its position from
    CIRO_PHONE_CAM_LAT, CIRO_PHONE_CAM_LON and CIRO_PHONE_CAM_BEARING when set. It is the team's own device."""
    if cam.get("kind") != "phone":
        return cam
    out = dict(cam)
    url = os.environ.get("CIRO_PHONE_CAM_URL", "").strip()
    if url.startswith(("http://", "https://")):
        out["feed_url"] = url
    for env, key in (("CIRO_PHONE_CAM_LAT", "lat"), ("CIRO_PHONE_CAM_LON", "lon"), ("CIRO_PHONE_CAM_BEARING", "bearing_deg")):
        try:
            if os.environ.get(env):
                out[key] = float(os.environ[env])
        except ValueError:
            pass
    return out


def _dist_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def angle_diff(a: float, b: float) -> float:
    d = abs(a - b) % 360
    return d if d <= 180 else 360 - d


def covers(cam: dict, lat: float, lon: float, radius_m: float = DEFAULT_RADIUS_M) -> bool:
    d = _dist_m(cam["lat"], cam["lon"], lat, lon)
    if d > min(radius_m, cam.get("range_m", radius_m)):
        return False
    if d < 1.0:
        return True  # standing under the camera
    half = cam.get("fov_deg", 90) / 2
    return angle_diff(cam["bearing_deg"], bearing_deg(cam["lat"], cam["lon"], lat, lon)) <= half


def select_cameras(lat: float, lon: float, cams: list[dict], limit: int = MAX_CAMERAS, radius_m: float = DEFAULT_RADIUS_M) -> list[dict]:
    """Cameras whose view cone contains the incident, nearest first, at most `limit`."""
    hits = [(_dist_m(c["lat"], c["lon"], lat, lon), c) for c in cams if covers(c, lat, lon, radius_m)]
    hits.sort(key=lambda t: (t[0], t[1]["id"]))
    return [{**c, "distance_m": round(d)} for d, c in hits[:limit]]
