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
                "provider": "osrm", "estimate": False}
    monkeypatch.setattr(proxy_routes, "get_route", fake)
    r = client.get("/api/route", params=dict(fromLng=67.0, fromLat=24.8, toLng=67.1, toLat=24.9))
    assert r.status_code == 200 and r.json()["provider"] == "osrm" and r.json()["etaMinutes"] == 2


def test_route_bad_input_is_422(client):
    assert client.get("/api/route", params=dict(fromLng="x", fromLat=1, toLng=2, toLat=2)).status_code == 422


def test_osrm_down_returns_a_labelled_estimate_not_an_error(client, monkeypatch):
    """AT-09. The route is drawn as an estimate and nothing else breaks."""
    proxy_routes._route_cache.clear()

    class Boom:
        async def __aenter__(self):
            raise ConnectionError("osrm down")

        async def __aexit__(self, *a):
            return False

    monkeypatch.setattr(proxy_routes.httpx, "AsyncClient", lambda **k: Boom())
    r = client.get("/api/route", params=dict(fromLng=67.0, fromLat=24.86, toLng=67.0, toLat=24.87))
    j = r.json()
    assert r.status_code == 200 and j["provider"] == "estimate" and j["estimate"] is True
    assert 1000 < j["distanceMeters"] < 1200 and j["etaSeconds"] > 100
    assert proxy_routes._route_cache == {}


def test_osrm_answers_are_cached(monkeypatch):
    import asyncio

    proxy_routes._route_cache.clear()
    n = {"calls": 0}
    payload = {"code": "Ok", "routes": [{"geometry": {"coordinates": [[1, 1], [2, 2]]}, "duration": 61, "distance": 500}]}

    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return payload

    class Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            n["calls"] += 1
            return Resp()

    monkeypatch.setattr(proxy_routes.httpx, "AsyncClient", lambda **k: Client())
    a = asyncio.run(proxy_routes.get_route(67.0, 24.8, 67.1, 24.9, now=0.0))
    b = asyncio.run(proxy_routes.get_route(67.00001, 24.8, 67.1, 24.9, now=5.0))
    c = asyncio.run(proxy_routes.get_route(67.0, 24.8, 67.1, 24.9, now=proxy_routes.ROUTE_CACHE_TTL_S + 1))
    assert a == b and a["provider"] == "osrm" and a["etaSeconds"] == 61
    assert n["calls"] == 2 and c["provider"] == "osrm"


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
