import json

from orchestrator.services import camera_catalog as cc


def test_every_shipped_camera_has_a_licence_and_a_cone():
    cams = json.loads(cc.DATA.read_text(encoding="utf-8"))["cameras"]
    assert len(cc.load()) == len(cams)
    for c in cams:
        assert c["licence"].strip() and 0 <= c["bearing_deg"] < 360 and c["fov_deg"] > 0


def test_a_camera_without_a_licence_is_never_loaded(tmp_path):
    f = tmp_path / "c.json"
    f.write_text(json.dumps({"cameras": [{"id": "a", "lat": 1, "lon": 1, "bearing_deg": 0, "licence": ""}, {"id": "b", "lat": 1, "lon": 1, "bearing_deg": 0}, {"id": "c", "lat": 1, "lon": 1, "bearing_deg": 0, "licence": "CC0"}]}))
    assert [c["id"] for c in cc.load(f)] == ["c"]


CAM = {"id": "x", "lat": 24.86, "lon": 67.0, "bearing_deg": 0, "fov_deg": 90, "range_m": 600}


def test_cone_contains_a_point_straight_ahead_and_rejects_behind_and_far():
    north = (24.86 + 300 / 111320, 67.0)
    assert cc.covers(CAM, *north)
    assert not cc.covers(CAM, 24.86 - 300 / 111320, 67.0)         # behind
    assert not cc.covers(CAM, 24.86 + 700 / 111320, 67.0)         # beyond range
    assert not cc.covers(CAM, 24.86, 67.0 + 300 / 101000)         # 90 degrees off, outside +-45


def _at(bearing, dist_m=300):
    import math
    dn = dist_m * math.cos(math.radians(bearing)) / 111320
    de = dist_m * math.sin(math.radians(bearing)) / (111320 * math.cos(math.radians(24.86)))
    return 24.86 + dn, 67.0 + de


def test_cone_edge_is_close_to_45_degrees():
    assert cc.covers(CAM, *_at(44))
    assert not cc.covers(CAM, *_at(46))
    assert cc.covers(CAM, *_at(316))      # same edge on the west side


def test_angle_wraps_around_north():
    assert cc.angle_diff(350, 10) == 20 and cc.angle_diff(0, 180) == 180


def test_selection_is_nearest_first_and_capped_at_three():
    cams = [{**CAM, "id": f"c{i}", "lat": 24.86 - i * 50 / 111320} for i in range(5)]
    got = cc.select_cameras(24.86 + 100 / 111320, 67.0, cams)
    assert [c["id"] for c in got] == ["c0", "c1", "c2"]
    assert got[0]["distance_m"] < got[1]["distance_m"]


def test_selection_returns_empty_when_nothing_sees_it():
    assert cc.select_cameras(24.9, 67.1, cc.load()) == []


def test_phone_camera_override_from_env(monkeypatch):
    monkeypatch.setenv("CIRO_PHONE_CAM_URL", "http://192.168.1.5:8080/shot.jpg")
    monkeypatch.setenv("CIRO_PHONE_CAM_LAT", "24.9")
    monkeypatch.setenv("CIRO_PHONE_CAM_BEARING", "bad")
    phone = [c for c in cc.load() if c["kind"] == "phone"][0]
    assert phone["feed_url"].endswith("shot.jpg") and phone["lat"] == 24.9 and phone["bearing_deg"] == 0


def test_phone_camera_rejects_non_http_url(monkeypatch):
    monkeypatch.setenv("CIRO_PHONE_CAM_URL", "file:///etc/passwd")
    assert [c for c in cc.load() if c["kind"] == "phone"][0]["feed_url"] is None
