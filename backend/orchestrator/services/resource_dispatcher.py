from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import httpx

from ..database import OrchestratorDatabase
from ..models import GeoPoint, IncidentRecord, ResourceRecord


CRISIS_RESOURCE_PRIORITY: dict[str, list[str]] = {
    "fire": ["fire_truck", "rescue_team", "ambulance"],
    "infrastructure": ["fire_truck", "rescue_team", "drone"],
    "flood": ["rescue_team", "water_tanker", "police_unit"],
    "accident": ["ambulance", "police_unit", "rescue_team"],
    "heatwave": ["ambulance", "medical_outreach", "water_tanker"],
    "disease_cluster": ["medical_outreach", "ambulance", "drone"],
    "power_outage": ["fire_truck", "rescue_team", "drone"],
    "protest": ["police_unit", "medical_outreach", "ambulance"],
    "unknown": ["rescue_team", "ambulance", "fire_truck", "police_unit"],
}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    earth_radius_km = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return earth_radius_km * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


@dataclass
class DispatchResult:
    resource: ResourceRecord
    distance_km: float
    eta_seconds: int
    eta_minutes: int
    route_coordinates: list[list[float]]
    route_provider: str
    route_fallback_reason: str | None = None


class NoAvailableResourceError(RuntimeError):
    """Raised when no eligible unit is available for dispatch."""


class ResourceDispatcher:
    """Computes nearest available unit from real store coordinates and claims it atomically."""

    def __init__(self, db: OrchestratorDatabase, route_backend_url: str | None = None) -> None:
        self.db = db
        self.route_backend_url = route_backend_url.rstrip("/") if route_backend_url else None

    async def select_and_dispatch(
        self,
        incident: IncidentRecord,
        preferred_resource_type: str | None = None,
    ) -> DispatchResult:
        priority_types = self._resolve_priority_types(incident.crisis_type, preferred_resource_type)
        candidates = self._rank_candidates(
            city=incident.city,
            target=incident.location,
            priority_types=priority_types,
        )
        if not candidates:
            raise NoAvailableResourceError(
                f"No available resources found for city '{incident.city}' matching {priority_types}"
            )

        for candidate, distance_km in candidates:
            route_coords, eta_seconds, provider, fallback_reason = await self._compute_route(
                from_point=candidate.current_position,
                to_point=incident.location,
                distance_km=distance_km,
            )
            eta_minutes = max(1, math.ceil(eta_seconds / 60))

            claimed = await self.db.atomic_claim_resource(
                resource_id=candidate.id,
                incident_id=incident.incident_id,
                updates={
                    "status": "en_route",
                    "target_position": incident.location,
                    "eta_seconds": eta_seconds,
                    "eta_minutes": eta_minutes,
                    "distance_km": round(distance_km, 2),
                    "route_coordinates": route_coords,
                    "route_provider": provider,
                    "route_fallback_reason": fallback_reason,
                },
            )
            if claimed is not None:
                return DispatchResult(
                    resource=claimed,
                    distance_km=round(distance_km, 2),
                    eta_seconds=eta_seconds,
                    eta_minutes=eta_minutes,
                    route_coordinates=route_coords,
                    route_provider=provider,
                    route_fallback_reason=fallback_reason,
                )

        raise NoAvailableResourceError(
            f"All eligible resources for '{incident.city}' were claimed concurrently"
        )

    def _resolve_priority_types(
        self,
        crisis_type: str,
        preferred_resource_type: str | None,
    ) -> list[str]:
        base = list(CRISIS_RESOURCE_PRIORITY.get(crisis_type, CRISIS_RESOURCE_PRIORITY["unknown"]))
        if preferred_resource_type and preferred_resource_type not in base:
            base.insert(0, preferred_resource_type)
        elif preferred_resource_type and preferred_resource_type in base:
            base.remove(preferred_resource_type)
            base.insert(0, preferred_resource_type)
        return base

    def _rank_candidates(
        self,
        city: str,
        target: GeoPoint,
        priority_types: list[str],
    ) -> list[tuple[ResourceRecord, float]]:
        available = self.db.list_resources(city=city, only_available=True)
        if not available:
            # Cross-city mutual aid fallback: search all available units within 150 km
            available = [
                r
                for r in self.db.list_resources(only_available=True)
                if haversine_km(r.current_position.lat, r.current_position.lng, target.lat, target.lng) <= 150.0
            ]

        def sort_key(resource: ResourceRecord) -> tuple[int, float]:
            type_rank = (
                priority_types.index(resource.type)
                if resource.type in priority_types
                else len(priority_types) + 1
            )
            dist = haversine_km(
                resource.current_position.lat,
                resource.current_position.lng,
                target.lat,
                target.lng,
            )
            return (type_rank, dist)

        ranked = sorted(available, key=sort_key)
        return [
            (
                res,
                haversine_km(
                    res.current_position.lat,
                    res.current_position.lng,
                    target.lat,
                    target.lng,
                ),
            )
            for res in ranked
        ]

    async def _compute_route(
        self,
        from_point: GeoPoint,
        to_point: GeoPoint,
        distance_km: float,
    ) -> tuple[list[list[float]], int, str, str | None]:
        # 1. Try existing CIRO Express backend route proxy if configured
        if self.route_backend_url:
            try:
                async with httpx.AsyncClient(timeout=4.0) as client:
                    resp = await client.get(
                        f"{self.route_backend_url}/api/route",
                        params={
                            "fromLng": from_point.lng,
                            "fromLat": from_point.lat,
                            "toLng": to_point.lng,
                            "toLat": to_point.lat,
                        },
                    )
                    resp.raise_for_status()
                    data: dict[str, Any] = resp.json()
                    coords = data.get("coords") or []
                    if len(coords) > 1:
                        return (
                            coords,
                            max(30, int(data.get("etaSeconds", 180))),
                            str(data.get("provider", "osrm")),
                            data.get("fallbackReason"),
                        )
            except Exception:
                pass

        # 2. Try OSRM public router directly
        try:
            url = (
                "https://router.project-osrm.org/route/v1/driving/"
                f"{from_point.lng},{from_point.lat};{to_point.lng},{to_point.lat}"
                "?overview=full&geometries=geojson"
            )
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                payload = resp.json()
                if payload.get("code") == "Ok" and payload.get("routes"):
                    route = payload["routes"][0]
                    coords = route["geometry"]["coordinates"]
                    if len(coords) > 1:
                        return (
                            coords,
                            max(30, int(math.ceil(float(route["duration"])))),
                            "osrm",
                            "direct_osrm",
                        )
        except Exception:
            pass

        # 3. Deterministic straight-line Haversine route fallback
        eta_seconds = max(45, int(round((distance_km / 35.0) * 3600)))
        coords = [
            [from_point.lng, from_point.lat],
            [to_point.lng, to_point.lat],
        ]
        return coords, eta_seconds, "haversine", "osrm_unreachable"
