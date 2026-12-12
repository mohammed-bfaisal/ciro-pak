"""
Generates synthetic demo frames for the four hackathon scenarios.

Why synthetic and not real stock footage: this bridged dev environment's
network allowlist does not reach image hosts like Wikimedia Commons or stock
footage sites (verified: PyPI reachable, upload.wikimedia.org is not), and
scraping arbitrary "stock footage" off the open web raises its own licensing
questions anyway. These frames are drawn programmatically instead: zero
licensing risk, zero network dependency, and built so the detectors in
detectors.py have something real to detect against (actual fire-colored
pixel regions, actual water-colored regions, actual humanoid-shaped blobs),
rather than only ever being exercised against a transcript.

The "violent_incident" frame deliberately contains no blood or gore, it is
a plain silhouette scene (a person-shaped blob lying horizontally next to
standing ones) used only to exercise the posture heuristic. Real deployment
would replace all four of these with actual CCTV frames.
"""

from __future__ import annotations

import os

import cv2
import numpy as np


def _canvas(w=640, h=480, bg=(40, 40, 45)):
    img = np.full((h, w, 3), bg, dtype=np.uint8)
    return img


def _draw_person(img, cx, cy, scale=1.0, lying=False, color=(60, 60, 200)):
    head_r = int(14 * scale)
    if lying:
        body_w, body_h = int(70 * scale), int(22 * scale)
        cv2.rectangle(img, (cx - body_w // 2, cy - body_h // 2), (cx + body_w // 2, cy + body_h // 2), color, -1)
        cv2.circle(img, (cx - body_w // 2 - head_r, cy), head_r, color, -1)
    else:
        body_w, body_h = int(26 * scale), int(60 * scale)
        cv2.rectangle(img, (cx - body_w // 2, cy - body_h // 2), (cx + body_w // 2, cy + body_h // 2), color, -1)
        cv2.circle(img, (cx, cy - body_h // 2 - head_r), head_r, color, -1)
        # legs
        cv2.line(img, (cx - 6, cy + body_h // 2), (cx - 10, cy + body_h // 2 + int(28 * scale)), color, max(2, int(6 * scale)))
        cv2.line(img, (cx + 6, cy + body_h // 2), (cx + 10, cy + body_h // 2 + int(28 * scale)), color, max(2, int(6 * scale)))


def make_fire_frame():
    img = _canvas(bg=(20, 18, 22))
    # dark building silhouette
    cv2.rectangle(img, (40, 60), (260, 480), (25, 25, 28), -1)
    for i in range(0, 200, 30):
        cv2.rectangle(img, (60 + i % 180, 80 + (i * 2) % 300), (80 + i % 180, 100 + (i * 2) % 300), (10, 10, 60), -1)
    rng = np.random.default_rng(7)
    # flame blob: layered warm-colored noisy ellipses
    for (cx, cy, rw, rh, color) in [
        (420, 340, 140, 160, (10, 80, 255)),   # deep red-orange (BGR)
        (430, 320, 100, 120, (0, 130, 255)),   # orange
        (440, 300, 60, 80, (0, 200, 255)),     # yellow-orange core
    ]:
        overlay = img.copy()
        cv2.ellipse(overlay, (cx, cy), (rw, rh), 0, 0, 360, color, -1)
        noise = rng.integers(0, 40, size=img.shape[:2], dtype=np.uint8)
        img = cv2.addWeighted(overlay, 0.9, img, 0.1, 0)
        img[..., 2] = cv2.add(img[..., 2], noise // 3)
    # smoke above flames
    cv2.ellipse(img, (420, 180), (160, 90), 0, 0, 360, (90, 90, 95), -1)
    return img


def make_flood_frame():
    img = _canvas(bg=(120, 140, 150))
    cv2.rectangle(img, (0, 260), (640, 480), (90, 95, 60), -1)  # turbid water, BGR brownish-blue
    rng = np.random.default_rng(3)
    noise = rng.integers(-6, 6, size=(220, 640), dtype=np.int16)
    region = img[260:480, :, :].astype(np.int16)
    for c in range(3):
        region[..., c] = np.clip(region[..., c] + noise, 0, 255)
    img[260:480, :, :] = region.astype(np.uint8)
    # half-submerged building/car shapes poking through
    cv2.rectangle(img, (80, 180), (180, 300), (60, 60, 65), -1)
    cv2.rectangle(img, (420, 220), (520, 300), (50, 50, 160), -1)  # car roof
    return img


def make_crowd_disturbance_frame():
    img = _canvas(bg=(180, 180, 185))
    cv2.rectangle(img, (0, 380), (640, 480), (90, 90, 95), -1)  # road
    positions = [(120, 300), (190, 310), (260, 295), (340, 305), (410, 300), (470, 315)]
    for i, (x, y) in enumerate(positions):
        color = (40, 40, 200) if i % 2 == 0 else (160, 40, 40)
        _draw_person(img, x, y, scale=1.1, color=color)
    return img


def make_violent_incident_frame():
    img = _canvas(bg=(170, 170, 175))
    cv2.rectangle(img, (0, 380), (640, 480), (90, 90, 95), -1)
    _draw_person(img, 180, 300, scale=1.2, color=(160, 40, 40))
    _draw_person(img, 460, 300, scale=1.2, color=(40, 40, 160))
    _draw_person(img, 320, 340, scale=1.1, lying=True, color=(50, 90, 90))  # person down, no gore colors
    return img


SCENARIOS = {
    "fire": make_fire_frame,
    "flood": make_flood_frame,
    "crowd_disturbance": make_crowd_disturbance_frame,
    "violent_incident": make_violent_incident_frame,
}


def generate_all(out_dir: str | None = None) -> dict[str, str]:
    out_dir = out_dir or os.path.join(os.path.dirname(os.path.abspath(__file__)), "samples")
    os.makedirs(out_dir, exist_ok=True)
    paths = {}
    for name, fn in SCENARIOS.items():
        img = fn()
        path = os.path.join(out_dir, f"{name}.png")
        cv2.imwrite(path, img)
        paths[name] = path
    return paths


if __name__ == "__main__":
    paths = generate_all()
    for name, path in paths.items():
        print(f"{name}: {path}")
