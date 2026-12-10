from __future__ import annotations

import asyncio
from fastapi import WebSocket

from .models import PipelineWsEvent


class WebSocketManager:
    """Broadcasts live orchestrator pipeline events to connected dashboards."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.add(websocket)

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.discard(websocket)

    async def broadcast(self, event: PipelineWsEvent) -> None:
        payload = event.model_dump_json()
        async with self._lock:
            targets = list(self._connections)
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(payload)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._connections.discard(ws)

    @property
    def client_count(self) -> int:
        return len(self._connections)
