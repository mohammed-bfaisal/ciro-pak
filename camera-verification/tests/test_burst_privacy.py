import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from burst import vote
from privacy import blur_faces


def r(label, conf, people=0):
    return {"flagged_type": label, "confidence": conf, "people_count": people}


class TestVote(unittest.TestCase):
    def test_three_of_five_accepts(self):
        v = vote([r("fire", .6), r("fire", .5), r("none", 0), r("fire", .7), r("none", 0)])
        self.assertEqual(v["verdict"], "fire")
        self.assertEqual(v["accepted"][0]["frames"], 3)
        self.assertEqual(v["best_frame"], 3)

    def test_two_of_five_rejects(self):
        v = vote([r("fire", .9), r("fire", .9), r("none", 0), r("none", 0), r("none", 0)])
        self.assertEqual(v["verdict"], "none")
        self.assertIn("0 of 5", v["chip"])

    def test_low_mean_confidence_rejects(self):
        v = vote([r("flood", .41), r("flood", .39), r("flood", .35), r("none", 0), r("none", 0)])
        self.assertEqual(v["verdict"], "none")

    def test_flicker_between_labels_does_not_accept(self):
        v = vote([r("fire", .8), r("flood", .8), r("fire", .8), r("flood", .8), r("none", 0)])
        self.assertEqual(v["verdict"], "none")

    def test_always_requires_human_review(self):
        self.assertTrue(vote([r("fire", .9)] * 5)["requires_human_review"])

    def test_chip_and_method(self):
        v = vote([r("fire", .8)] * 4 + [r("none", 0)])
        self.assertEqual(v["chip"], "FIRE 4 of 5 frames, 0.80")
        self.assertEqual(v["accepted"][0]["method"], "hsv_color_heuristic")

    def test_median_people(self):
        v = vote([r("none", 0, p) for p in (1, 9, 3, 2, 4)])
        self.assertEqual(v["people_count"], 3)


class TestPrivacy(unittest.TestCase):
    def test_no_face_returns_same_pixels(self):
        img = np.full((120, 160, 3), 90, np.uint8)
        out, n = blur_faces(img)
        self.assertEqual(n, 0)
        self.assertTrue((out == img).all())
        self.assertIsNot(out, img)

    def test_input_not_mutated(self):
        img = np.random.RandomState(1).randint(0, 255, (120, 160, 3), dtype=np.uint8)
        before = img.copy()
        blur_faces(img)
        self.assertTrue((img == before).all())


if __name__ == "__main__":
    unittest.main()
