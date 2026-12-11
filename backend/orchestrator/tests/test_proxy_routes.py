"""T-08 tests for the routes, weather, traffic and OpenRouter proxy ported from the Node service."""
import pytest
from fastapi.testclient import TestClient

from orchestrator.app import create_app
from orchestrator.config import OrchestratorSettings
from orchestrator.services import proxy_routes


@pytest.fixture
def client(tmp_path):
    app = create_app(OrchestratorSettings(db_path=tmp_path / "t.db", storage_dir=tmp_path / "s"))
    with TestClient(app) as c:
        yield c


def test_health_reports_proxy_features(client):
    f = client.get("/api/health").json()["features"]
    assert f["routingProxy"] is True and set(f) == {"weatherProxy", "trafficProxy", "routingProxy", "openrouterProxy"}


def test_route_returns_osrm_shape(client, monkeypatch):
    async def fake(*a):
        return {"coords": [[67.0, 24.8], [67.1, 24.9]], "etaSeconds": 120, "etaMinutes": 2, "distanceMeters": 900.0,
                "provider": "osrm", "fallbackReason": "google_maps_key_missing"}
    monkeypatch.setattr(proxy_routes, "get_route", fake)
    r = client.get("/api/route", params=dict(fromLng=67.0, fromLat=24.8, toLng=67.1, toLat=24.9))
    assert r.status_code == 200 and r.json()["provider"] == "osrm" and r.json()["etaMinutes"] == 2


def test_route_503_when_osrm_down_and_400_on_bad_input(client, monkeypatch):
    async def none(*a):
        return None
    monkeypatch.setattr(proxy_routes, "get_route", none)
    assert client.get("/api/route", params=dict(fromLng=1, fromLat=1, toLng=2, toLat=2)).status_code == 503
    assert client.get("/api/route", params=dict(fromLng="x", fromLat=1, toLng=2, toLat=2)).status_code == 422


def test_weather_mock_when_no_key_and_unknown_city(client, monkeypatch):
    monkeypatch.delenv("WEATHER_API_KEY", raising=False)
    w = client.get("/api/weather/karachi").json()
    assert w["id"] == "weather-karachi-mock" and w["rawData"]["fallbackReason"] == "weather_key_missing"
    assert client.get("/api/weather/atlantis").status_code == 400


def test_traffic_is_deterministic(client):
    a = client.get("/api/traffic/flow", params=dict(lat=24.86, lng=67.0)).json()
    b = client.get("/api/traffic/flow", params=dict(lat=24.86, lng=67.0)).json()
    assert a["provider"] == "simulated" and a["currentSpeed"] == b["currentSpeed"] and a["congestionLevel"] in {"free", "moderate", "heavy", "standstill"}


def test_congestion_thresholds():
    c = proxy_routes.congestion_from_speeds
    assert c(46, 46) == "free" and c(25, 46) == "moderate" and c(10, 46) == "heavy" and c(5, 46) == "standstill"


def test_openrouter_validation_and_fallback(client, monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    assert client.post("/api/openrouter/chat", json={}).status_code == 400
    assert client.post("/api/openrouter/chat", json={"prompt": "x" * 5000}).status_code == 400
    assert client.post("/api/openrouter/chat", json={"prompt": "hi", "model": "evil/model"}).status_code == 400
    ok = client.post("/api/openrouter/chat", json={"prompt": "hi"}).json()
    assert ok["provider"] == "fallback" and ok["fallbackReason"] == "openrouter_key_missing"
