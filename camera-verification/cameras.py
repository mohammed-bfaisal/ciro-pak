"""Small seed set of CCTV camera locations per city, same spirit as
backend/orchestrator/data/resources_seed.json but for cameras instead of
response units. In a real deployment these would be the actual camera
registry (traffic authority feeds, ptz cameras, etc.); here it's a
reasonable, documented placeholder so "pull the nearest camera" is a real
lookup rather than hand-waved.
"""

from __future__ import annotations

import math

# (camera_id, label, city, lat, lng)
CAMERAS: list[dict] = [
    {"camera_id": "khi-cam-saddar", "label": "Saddar Market CCTV", "city": "karachi", "lat": 24.8600, "lng": 67.0300},
    {"camera_id": "khi-cam-clifton", "label": "Clifton Beachfront CCTV", "city": "karachi", "lat": 24.8138, "lng": 67.0300},
    {"camera_id": "khi-cam-korangi", "label": "Korangi Industrial Area CCTV", "city": "karachi", "lat": 24.8438, "lng": 67.1250},
    {"camera_id": "isb-cam-g9", "label": "G-9 Markaz CCTV", "city": "islamabad", "lat": 33.6938, "lng": 73.0387},
    {"camera_id": "isb-cam-bluearea", "label": "Blue Area CCTV", "city": "islamabad", "lat": 33.7090, "lng": 73.0550},
    {"camera_id": "isb-cam-expressway", "label": "Islamabad Expressway CCTV", "city": "islamabad", "lat": 33.6730, "lng": 73.0790},
    {"camera_id": "lhr-cam-mall-road", "label": "Mall Road CCTV", "city": "lahore", "lat": 31.5600, "lng": 74.3300},
    {"camera_id": "lhr-cam-jinnah-bridge", "label": "Jinnah Bridge CCTV", "city": "lahore", "lat": 31.5820, "lng": 74.3290},
    {"camera_id": "rwp-cam-commercial", "label": "Rawalpindi Commercial Area CCTV", "city": "rawalpindi", "lat": 33.5970, "lng": 73.0480},
    {"camera_id": "pew-cam-cantt", "label": "Peshawar Cantt CCTV", "city": "peshawar", "lat": 34.0080, "lng": 71.5370},
]


def _haversine_km(lat1, lng1, lat2, lng2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def nearest_camera(lat: float, lng: float, city: str | None = None) -> dict | None:
    pool = [c for c in CAMERAS if not city or c["city"] == city] or CAMERAS
    best = min(pool, key=lambda c: _haversine_km(lat, lng, c["lat"], c["lng"]))
    distance_km = round(_haversine_km(lat, lng, best["lat"], best["lng"]), 3)
    return {**best, "distance_km": distance_km}
