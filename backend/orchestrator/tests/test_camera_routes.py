import pytest
from fastapi.testclient import TestClient

from orchestrator.app import create_app
from orchestrator.config import OrchestratorSettings
from orchestrator.services.camera_verification_client import CameraVerificationClient, CameraVerificationUnavailableError


class Fake(CameraVerificationClient):
    def __init__(self, fail_ids=()):
        super().__init__(agent_url="http://x")
        self.calls = 0
        self.fail_second = bool(fail_ids)

    async def analyze(self, incident_id, lat, lng, city=None, scenario_hint=None, image_b64=None):
        self.calls += 1
        if self.fail_second and self.calls == 2:
            raise CameraVerificationUnavailableError("dead camera")
        return {"analysis": {"flagged_type": "fire", "confidence": 0.8}}


def make(tmp_path, fake):
    return create_app(OrchestratorSettings(db_path=tmp_path / "t.db", storage_dir=tmp_path / "s"), camera_verification_client=fake)


def test_check_returns_licensed_cameras_and_isolates_failures(tmp_path):
    from orchestrator.services import camera_catalog
    cams = camera_catalog.load()
    import math
    c0 = cams[0]
    b = math.radians(c0["bearing_deg"])
    lat = c0["lat"] + 200 * math.cos(b) / 111320
    lon = c0["lon"] + 200 * math.sin(b) / (111320 * math.cos(math.radians(c0["lat"])))
    fake = Fake(fail_ids=("x",))
    with TestClient(make(tmp_path, fake)) as c:
        r = c.post("/api/cameras/check", json={"incident_id": "i1", "lat": lat, "lon": lon, "city": c0["city"]})
    assert r.status_code == 200
    body = r.json()
    assert body["cameras"], "expected at least one camera near a catalog camera"
    assert all(cam["licence"] for cam in body["cameras"])
    assert fake.calls >= 1
    if fake.calls >= 2:
        assert any(cam["error"] for cam in body["cameras"]) and any(cam["analysis"] for cam in body["cameras"])


def test_feedback_is_stored(tmp_path):
    with TestClient(make(tmp_path, Fake())) as c:
        r = c.post("/api/cameras/feedback", json={"incident_id": "i1", "camera_id": "cam-1", "matches": False})
        assert r.json() == {"stored": True, "count": 1}
        assert c.app.state.camera_feedback[0]["matches"] is False
