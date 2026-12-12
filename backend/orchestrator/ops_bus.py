"""OpsEvent log and fan-out (T-06, spec 15.1).

Every event gets a sequence number per shift. The log is kept in memory so a client that
reconnects with ?since=N receives exactly the events it missed. Events are validated against
schemas/ops_event.json when `validate=True` (tests and dev), never silently dropped.
"""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import WebSocket

from .services import firestore_sink

SCHEMA_PATH = Path(__file__).parent / "schemas" / "ops_event.json"
MAX_LOG = 20000  # events kept per shift


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class OpsBus:
    def __init__(self, validate: bool = False) -> None:
        self._log: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self._next: dict[str, int] = defaultdict(int)
        self._clients: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()
        self._validator = None
        if validate:
            import jsonschema

            self._validator = jsonschema.Draft7Validator(json.loads(SCHEMA_PATH.read_text()))

    def make_event(self, shift_id: str, type_: str, /, **fields: Any) -> dict[str, Any]:
        seq = self._next[shift_id]
        self._next[shift_id] = seq + 1
        ev = {"seq": seq, "at": _now(), "type": type_, **fields}
        if self._validator is not None:
            self._validator.validate(ev)
        return ev

    async def emit(self, shift_id: str, type_: str, /, **fields: Any) -> dict[str, Any]:
        ev = self.make_event(shift_id, type_, **fields)
        log = self._log[shift_id]
        log.append(ev)
        if len(log) > MAX_LOG:
            del log[: len(log) - MAX_LOG]
        await self._fan_out(shift_id, ev)
        if firestore_sink.enabled():
            asyncio.ensure_future(firestore_sink.mirror(shift_id, ev))
        return ev

    def since(self, shift: str, seq: int = -1) -> list[dict[str, Any]]:
        """Events with a sequence number greater than `seq`."""
        return [e for e in self._log[shift] if e["seq"] > seq]

    async def _fan_out(self, shift: str, ev: dict[str, Any]) -> None:
        payload = json.dumps(ev)
        stale = []
        for ws in list(self._clients[shift]):
            try:
                await ws.send_text(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._clients[shift].discard(ws)

    async def attach(self, shift: str, ws: WebSocket, since: int = -1) -> None:
        """Accept, replay the backlog, then add to the live set. Held under the lock so no event is lost between replay and live."""
        await ws.accept()
        async with self._lock:
            for ev in self.since(shift, since):
                await ws.send_text(json.dumps(ev))
            self._clients[shift].add(ws)

    def detach(self, shift: str, ws: WebSocket) -> None:
        self._clients[shift].discard(ws)

    def client_count(self, shift: str) -> int:
        return len(self._clients[shift])
