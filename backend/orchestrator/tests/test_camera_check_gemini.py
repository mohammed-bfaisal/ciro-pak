"""The Camera tab falls back to Gemini vision when the YOLO verifier is off."""
from fastapi.testclient import TestClient
from orchestrator.app import create_app
from orchestrator.services import camera_vision
async def fake_look(lat, lon, t=None, d=None):
    return {"camera":"KHI-CAM-01","camera_name":"Test cam","covers_scene":False,"distance_m":420,"sees":["cars","road"],"hazards":["none"],"matches_report":"unclear","traffic":"moderate","note":"Normal traffic.","vision_model":"gemini-x"}
def test_gemini_fallback(monkeypatch):
    monkeypatch.setattr(camera_vision, 'look', fake_look)
    c = TestClient(create_app())
    r = c.post("/api/cameras/check", json={"incident_id":"i","lat":24.86,"lon":67.08})
    j = r.json()
    assert r.status_code == 200 and j["enabled"] is True
    a = j["cameras"][0]["analysis"]
    assert a["chip"] == "GEMINI VISION, NO HAZARD SEEN" and "gemini-x" in a["method_summary"] and j["cameras"][0]["demo"] is True
