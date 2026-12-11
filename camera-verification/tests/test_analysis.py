import os
import sys
import unittest

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analysis import analyze_frame
from cameras import nearest_camera
from sample_frames import generate_all

SAMPLES_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "samples")


class TestCameraAnalysis(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        generate_all(SAMPLES_DIR)

    def _load(self, name):
        img = cv2.imread(os.path.join(SAMPLES_DIR, f"{name}.png"))
        self.assertIsNotNone(img, f"missing sample frame for {name}")
        return img

    def test_fire_frame_flags_fire(self):
        result = analyze_frame(self._load("fire"))
        self.assertEqual(result["flagged_type"], "fire")
        self.assertGreaterEqual(result["confidence"], 0.4)
        self.assertTrue(result["requires_human_review"])

    def test_flood_frame_flags_flood(self):
        result = analyze_frame(self._load("flood"))
        self.assertEqual(result["flagged_type"], "flood")
        self.assertGreaterEqual(result["confidence"], 0.4)

    def test_crowd_frame_flags_crowd_disturbance(self):
        result = analyze_frame(self._load("crowd_disturbance"))
        self.assertEqual(result["flagged_type"], "crowd_disturbance")
        self.assertGreaterEqual(result["people_count"], 4)

    def test_violent_incident_frame_flags_without_gore(self):
        result = analyze_frame(self._load("violent_incident"))
        self.assertEqual(result["flagged_type"], "violent_incident")
        self.assertTrue(result["requires_human_review"])
        # Never auto-confirms from vision alone.
        self.assertNotIn("confirmed", result["flagged_type"])

    def test_scenario_hint_mismatch_is_flagged_not_silently_trusted(self):
        result = analyze_frame(self._load("fire"), scenario_hint="flood")
        self.assertEqual(result["flagged_type"], "fire")  # real detection wins over the hint
        self.assertTrue(result["hint_mismatch"])

    def test_nearest_camera_lookup_returns_distance(self):
        cam = nearest_camera(lat=24.86, lng=67.03, city="karachi")
        self.assertIsNotNone(cam)
        self.assertIn("distance_km", cam)
        self.assertEqual(cam["city"], "karachi")


if __name__ == "__main__":
    unittest.main()
