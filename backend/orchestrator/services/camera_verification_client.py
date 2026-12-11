"""Client for the standalone camera-verification agent (camera-verification/
at the repo root, Zaryab's proposal section 3.6). Optional and informational:
if CAMERA_VERIFICATION_AGENT_URL isn't configured, the pipeline simply skips
this stage rather than fabricating a result, same "never rubber-stamp"
principle as verification_agent.py.
"""

from __future__ import annotations

from typing import Any

import httpx


class CameraVerificationUnavailableError(RuntimeError):
    pass


class CameraVerificationClient:
    def __init__(self, agent_url: str | None = None, timeout_seconds: float = 10.0) -> None:
        self.agent_url = agent_url.strip() if agent_url else None
        self.timeout_seconds = timeout_seconds

    @property
    def enabled(self) -> bool:
        return bool(self.agent_url)

    async def analyze(
        self,
        incident_id: str,
        lat: float,
        lng: float,
        city: str | None = None,
        scenario_hint: str | None = None,
        image_b64: str | None = None,
    ) -> dict[str, Any]:
        if not self.agent_url:
            raise CameraVerificationUnavailableError("CAMERA_VERIFICATION_AGENT_URL is not configured")
        body: dict[str, Any] = {"incident_id": incident_id, "lat": lat, "lng": lng}
        if city:
            body["city"] = city
        if scenario_hint:
            body["scenario_hint"] = scenario_hint
        if image_b64:
            body["image_b64"] = image_b64
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.post(self.agent_url, json=body, headers={"Content-Type": "application/json"})
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:
            raise CameraVerificationUnavailableError(f"Camera verification agent at {self.agent_url} failed or unreachable: {exc}") from exc
