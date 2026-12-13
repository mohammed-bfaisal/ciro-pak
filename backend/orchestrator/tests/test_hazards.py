import asyncio
from datetime import date

from fastapi.testclient import TestClient

from orchestrator.services import hazards


def hrs(mm_list, temp=25.0):
    return [{"t": f"2026-12-13T{i:02d}:00", "mm": m, "temp": temp} for i, m in enumerate(mm_list)]


def test_dry_day_has_no_alerts():
    assert hazards.assess(hrs([0.0] * 24), []) == []


def test_heavy_hour_raises_a_flood_warning():
    out = hazards.assess(hrs([0, 0, 12.0] + [0] * 21), [])
    assert out[0]["kind"] == "flood" and out[0]["level"] == "warning"


def test_steady_rain_total_raises_a_watch():
    out = hazards.assess(hrs([1.0] * 24), [])
    assert out[0]["kind"] == "flood" and out[0]["level"] == "watch"


def test_heat_and_quake_alerts():
    out = hazards.assess(hrs([0] * 24, temp=43.0), [{"mag": 4.8, "place": "80 km N of Karachi"}])
    kinds = {a["kind"]: a["level"] for a in out}
    assert kinds["heat"] == "warning" and kinds["quake"] == "alert"


def test_current_survives_a_failing_feed(monkeypatch):
    hazards.clear_cache()

    async def boom(url, params):
        raise RuntimeError("offline")
    monkeypatch.setattr(hazards, "fetch_json", boom)
    out = asyncio.run(hazards.current(24.86, 67.0))
    assert out["alerts"] == [] and "weather" in out["errors"] and "quakes" in out["errors"]


def test_current_parses_both_feeds_and_caches(monkeypatch):
    hazards.clear_cache()
    calls = []

    async def fake(url, params):
        calls.append(url)
        if "open-meteo" in url:
            return {"current": {"time": "2026-12-13T08:00", "temperature_2m": 24.0, "precipitation": 0.0},
                    "hourly": {"time": [f"2026-12-13T{h:02d}:00" for h in range(24)] + [f"2026-12-14T{h:02d}:00" for h in range(24)],
                               "precipitation": [0.0] * 10 + [11.0] + [0.0] * 37, "temperature_2m": [24.0] * 48}}
        return {"features": [{"properties": {"mag": 3.9, "place": "near Thatta", "time": 1765600000000}, "geometry": {"coordinates": [68.0, 24.7, 10]}}]}
    monkeypatch.setattr(hazards, "fetch_json", fake)
    a = asyncio.run(hazards.current(24.86, 67.0))
    assert a["forecast"][0]["t"].startswith("2026-12-13T08") and len(a["forecast"]) == 24
    assert {x["kind"] for x in a["alerts"]} == {"flood", "quake"}
    n = len(calls)
    b = asyncio.run(hazards.current(24.86, 67.0))
    assert b["cached"] is True and len(calls) == n


def test_rain_on_sums_a_past_day(monkeypatch):
    hazards.clear_cache()

    async def fake(url, params):
        assert "archive" in url and params["start_date"] == "2022-08-25"
        return {"hourly": {"time": [f"2022-08-25T{h:02d}:00" for h in range(24)], "precipitation": [0.0] * 20 + [5.0, 9.0, 1.0, 0.0], "temperature_2m": [28.0] * 24}}
    monkeypatch.setattr(hazards, "fetch_json", fake)
    out = asyncio.run(hazards.rain_on(24.86, 67.0, date(2022, 8, 25)))
    assert out["total_mm"] == 15.0 and out["peak_mm_h"] == 9.0 and out["peak_at"].endswith("21:00")


def test_routes_validate_the_date(monkeypatch):
    from orchestrator.app import create_app
    c = TestClient(create_app())
    assert c.get("/api/hazards/rain", params={"date": "not-a-date"}).status_code == 400
    assert c.get("/api/hazards/rain", params={"date": "2999-01-01"}).status_code == 400


def test_describe_gives_one_line_for_the_agents():
    from orchestrator.services import hazards
    line = hazards.describe({"now": {"temp": 18.7, "mm": 0}, "forecast": [{"mm": 0.3}, {"mm": 1.2}], "alerts": [{"text": "Heat watch."}]})
    assert "19 C" in line and "peak 1.2 mm" in line and "Heat watch." in line


def test_camera_vision_hazard_string_is_not_split_into_letters():
    from orchestrator.services.camera_vision import _as_list
    assert _as_list("none") == []
    assert _as_list("fire near the road") == ["fire near the road"]
    assert _as_list(["smoke", ""]) == ["smoke"]
