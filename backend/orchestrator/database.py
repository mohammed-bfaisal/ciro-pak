from __future__ import annotations

import asyncio
import json
import sqlite3
from pathlib import Path
from typing import Any

from .models import (
    CallRecord,
    GeoPoint,
    IncidentRecord,
    ResourceRecord,
    TraceEvent,
    utc_now_iso,
)


CITY_CENTERS: dict[str, tuple[float, float, str]] = {
    "karachi": (24.8607, 67.0011, "Karachi"),
    "islamabad": (33.6844, 73.0479, "Islamabad"),
    "lahore": (31.5204, 74.3587, "Lahore"),
    "rawalpindi": (33.6007, 73.0679, "Rawalpindi"),
    "faisalabad": (31.4504, 73.1350, "Faisalabad"),
    "multan": (30.1575, 71.5249, "Multan"),
    "gujranwala": (32.1877, 74.1945, "Gujranwala"),
    "sialkot": (32.4945, 74.5229, "Sialkot"),
    "bahawalpur": (29.3956, 71.6836, "Bahawalpur"),
    "sargodha": (32.0830, 72.6748, "Sargodha"),
    "peshawar": (34.0150, 71.5249, "Peshawar"),
    "abbottabad": (34.1463, 73.2117, "Abbottabad"),
    "quetta": (30.1798, 66.9750, "Quetta"),
    "gwadar": (25.1216, 62.3254, "Gwadar"),
    "hyderabad": (25.3960, 68.3578, "Hyderabad"),
    "sukkur": (27.7052, 68.8570, "Sukkur"),
}


class OrchestratorDatabase:
    """SQLite-backed state store with atomic resource locking."""

    def __init__(self, db_path: Path, seed_resources_path: Path) -> None:
        self.db_path = db_path
        self.seed_resources_path = seed_resources_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._dispatch_lock = asyncio.Lock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA foreign_keys=ON;")
        self._init_schema()
        self.seed_resources_if_empty()

    def close(self) -> None:
        self._conn.close()

    def _init_schema(self) -> None:
        with self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS incidents (
                    incident_id TEXT PRIMARY KEY,
                    call_id TEXT NOT NULL,
                    city TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS calls (
                    call_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    status TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS resources (
                    id TEXT PRIMARY KEY,
                    city TEXT NOT NULL,
                    type TEXT NOT NULL,
                    label TEXT NOT NULL,
                    status TEXT NOT NULL,
                    assigned_incident_id TEXT,
                    lat REAL NOT NULL,
                    lng REAL NOT NULL,
                    location_label TEXT NOT NULL,
                    capacity INTEGER NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS trace_events (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    stage TEXT NOT NULL,
                    status TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                """
            )

    def seed_resources_if_empty(self) -> int:
        row = self._conn.execute("SELECT COUNT(*) AS cnt FROM resources").fetchone()
        if row and row["cnt"] > 0:
            return 0
        return self.reseed_resources()

    def reseed_resources(self) -> int:
        if not self.seed_resources_path.exists():
            return 0
        raw = json.loads(self.seed_resources_path.read_text(encoding="utf-8"))
        count = 0
        with self._conn:
            self._conn.execute("DELETE FROM resources")
            for city, items in raw.items():
                for item in items:
                    loc = item["location"]
                    geo = GeoPoint(lat=float(loc["lat"]), lng=float(loc["lng"]), label=str(loc["label"]))
                    record = ResourceRecord(
                        id=str(item["id"]),
                        city=str(city),
                        type=str(item["type"]),
                        label=str(item["label"]),
                        status="available",
                        location=geo,
                        current_position=geo,
                        assigned_incident_id=None,
                        capacity=int(item.get("capacity", 4)),
                        current_load=int(item.get("currentLoad", 0)),
                        source=item.get("source"),
                        updated_at=utc_now_iso(),
                    )
                    self._insert_resource_row(record)
                    count += 1
        return count

    def _insert_resource_row(self, record: ResourceRecord) -> None:
        self._conn.execute(
            """
            INSERT OR REPLACE INTO resources
            (id, city, type, label, status, assigned_incident_id, lat, lng, location_label, capacity, payload_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.id,
                record.city,
                record.type,
                record.label,
                record.status,
                record.assigned_incident_id,
                record.location.lat,
                record.location.lng,
                record.location.label,
                record.capacity,
                record.model_dump_json(),
            ),
        )

    def save_incident(self, incident: IncidentRecord) -> IncidentRecord:
        incident.updated_at = utc_now_iso()
        with self._conn:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO incidents
                (incident_id, call_id, city, status, created_at, updated_at, payload_json)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    incident.incident_id,
                    incident.call_id,
                    incident.city,
                    incident.status,
                    incident.created_at,
                    incident.updated_at,
                    incident.model_dump_json(),
                ),
            )
        return incident

    def get_incident(self, incident_id: str) -> IncidentRecord | None:
        row = self._conn.execute(
            "SELECT payload_json FROM incidents WHERE incident_id = ?",
            (incident_id,),
        ).fetchone()
        if not row:
            return None
        return IncidentRecord.model_validate_json(row["payload_json"])

    def get_incident_by_call_id(self, call_id: str) -> IncidentRecord | None:
        row = self._conn.execute(
            "SELECT payload_json FROM incidents WHERE call_id = ?",
            (call_id,),
        ).fetchone()
        if not row:
            return None
        return IncidentRecord.model_validate_json(row["payload_json"])

    def list_incidents(self, limit: int = 50) -> list[IncidentRecord]:
        rows = self._conn.execute(
            "SELECT payload_json FROM incidents ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [IncidentRecord.model_validate_json(row["payload_json"]) for row in rows]

    def save_call(self, call: CallRecord) -> CallRecord:
        with self._conn:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO calls
                (call_id, incident_id, provider, status, started_at, payload_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    call.call_id,
                    call.incident_id,
                    call.provider,
                    call.status,
                    call.started_at,
                    call.model_dump_json(),
                ),
            )
        return call

    def get_call(self, call_id: str) -> CallRecord | None:
        row = self._conn.execute(
            "SELECT payload_json FROM calls WHERE call_id = ?",
            (call_id,),
        ).fetchone()
        if not row:
            return None
        return CallRecord.model_validate_json(row["payload_json"])

    def list_calls(self, limit: int = 50) -> list[CallRecord]:
        rows = self._conn.execute(
            "SELECT payload_json FROM calls ORDER BY started_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [CallRecord.model_validate_json(row["payload_json"]) for row in rows]

    def add_trace_event(self, event: TraceEvent) -> TraceEvent:
        with self._conn:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO trace_events
                (id, incident_id, timestamp, stage, status, payload_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    event.id,
                    event.incident_id,
                    event.timestamp,
                    event.stage,
                    event.status,
                    event.model_dump_json(),
                ),
            )
        return event

    def get_trace_events(self, incident_id: str) -> list[TraceEvent]:
        rows = self._conn.execute(
            "SELECT payload_json FROM trace_events WHERE incident_id = ? ORDER BY timestamp ASC",
            (incident_id,),
        ).fetchall()
        return [TraceEvent.model_validate_json(row["payload_json"]) for row in rows]

    def list_resources(self, city: str | None = None, only_available: bool = False) -> list[ResourceRecord]:
        clauses: list[str] = []
        params: list[Any] = []
        if city:
            clauses.append("city = ?")
            params.append(city)
        if only_available:
            clauses.append("status = 'available' AND assigned_incident_id IS NULL")
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = self._conn.execute(
            f"SELECT payload_json FROM resources {where} ORDER BY city, id",
            params,
        ).fetchall()
        return [ResourceRecord.model_validate_json(row["payload_json"]) for row in rows]

    def get_resource(self, resource_id: str) -> ResourceRecord | None:
        row = self._conn.execute(
            "SELECT payload_json FROM resources WHERE id = ?",
            (resource_id,),
        ).fetchone()
        if not row:
            return None
        return ResourceRecord.model_validate_json(row["payload_json"])

    async def atomic_claim_resource(
        self,
        resource_id: str,
        incident_id: str,
        updates: dict[str, Any],
    ) -> ResourceRecord | None:
        """Atomically transition an available resource to dispatched/en_route."""
        async with self._dispatch_lock:
            with self._conn:
                row = self._conn.execute(
                    "SELECT payload_json FROM resources WHERE id = ? AND status = 'available' AND assigned_incident_id IS NULL",
                    (resource_id,),
                ).fetchone()
                if not row:
                    return None
                resource = ResourceRecord.model_validate_json(row["payload_json"])
                for key, value in updates.items():
                    setattr(resource, key, value)
                resource.assigned_incident_id = incident_id
                resource.updated_at = utc_now_iso()
                cursor = self._conn.execute(
                    """
                    UPDATE resources
                    SET status = ?, assigned_incident_id = ?, payload_json = ?
                    WHERE id = ? AND status = 'available' AND assigned_incident_id IS NULL
                    """,
                    (
                        resource.status,
                        incident_id,
                        resource.model_dump_json(),
                        resource_id,
                    ),
                )
                if cursor.rowcount != 1:
                    return None
                return resource

    async def update_resource(self, resource: ResourceRecord) -> ResourceRecord:
        async with self._dispatch_lock:
            resource.updated_at = utc_now_iso()
            with self._conn:
                self._insert_resource_row(resource)
            return resource

    async def release_resource(self, resource_id: str) -> ResourceRecord | None:
        async with self._dispatch_lock:
            resource = self.get_resource(resource_id)
            if not resource:
                return None
            resource.status = "available"
            resource.assigned_incident_id = None
            resource.current_position = resource.location
            resource.target_position = None
            resource.eta_seconds = None
            resource.eta_minutes = None
            resource.distance_km = None
            resource.route_coordinates = None
            resource.route_provider = None
            resource.route_fallback_reason = None
            resource.updated_at = utc_now_iso()
            with self._conn:
                self._insert_resource_row(resource)
            return resource
