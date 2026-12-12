import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from traffic import Tracker, build_timeline, scale_from_reference, speed_kmh


def moving(speed_px_s, fps=10, secs=4, x0=0, y=100, w=40, h=20, label="car"):
    return [(i / fps, [{"label": label, "box": [x0 + speed_px_s * i / fps, y, w, h]}]) for i in range(int(fps * secs))]


class TestTraffic(unittest.TestCase):
    def test_scale_from_reference(self):
        self.assertAlmostEqual(scale_from_reference((0, 0), (100, 0), 10), 0.1)
        with self.assertRaises(ValueError):
            scale_from_reference((1, 1), (1, 1), 10)

    def test_speed_recovered_within_five_percent(self):
        # 200 px/s at 0.1 m/px is 20 m/s, 72 km/h
        tl = build_timeline(moving(200), 0.1, {})
        last = [b for b in tl["frames"][-1]["boxes"]][0]
        self.assertAlmostEqual(last["kmh"], 72.0, delta=72 * 0.05)

    def test_single_id_kept_for_one_vehicle(self):
        tl = build_timeline(moving(150), 0.1, {})
        ids = {b["id"] for f in tl["frames"] for b in f["boxes"]}
        self.assertEqual(len(ids), 1)

    def test_two_vehicles_keep_separate_ids_and_speeds(self):
        a, b = moving(100, y=50), moving(300, y=200)
        frames = [(t, da + db) for (t, da), (_, db) in zip(a, b)]
        tl = build_timeline(frames, 0.1, {})
        last = {bx["box"][1]: bx for bx in tl["frames"][-1]["boxes"]}
        self.assertEqual(len({bx["id"] for bx in last.values()}), 2)
        self.assertAlmostEqual(last[50]["kmh"], 36.0, delta=3)
        self.assertAlmostEqual(last[200]["kmh"], 108.0, delta=6)

    def test_people_are_ignored(self):
        tr = Tracker()
        self.assertEqual(tr.update(0, [{"label": "person", "box": [1, 1, 5, 5]}]), [])

    def test_not_enough_history_gives_none(self):
        self.assertIsNone(speed_kmh([(0.0, 1, 1)], 0.1))

    def test_track_dropped_after_missed_frames(self):
        tr = Tracker(max_missed=2)
        tr.update(0, [{"label": "car", "box": [0, 0, 10, 10]}])
        for i in range(1, 5):
            tr.update(i / 10, [])
        self.assertEqual(len(tr.tracks), 0)


if __name__ == "__main__":
    unittest.main()


class TestSimulatedClip(unittest.TestCase):
    def test_simulated_clip_speeds_match_ground_truth(self):
        import tempfile
        import analyze_clip as ac
        with tempfile.TemporaryDirectory() as d:
            frames, vs = ac.simulate(os.path.join(d, "x.mp4"))
        tl = build_timeline(frames, ac.SIM_SCALE, {})
        seen = {}
        for f in tl["frames"]:
            for b in f["boxes"]:
                if b["kmh"] is not None:
                    seen[b["id"]] = b["kmh"]
        truth = sorted(v["kmh"] for v in vs)
        got = sorted(seen.values())
        self.assertEqual(len(got), len(truth))
        for g, t in zip(got, truth):
            self.assertAlmostEqual(g, t, delta=t * 0.05)
