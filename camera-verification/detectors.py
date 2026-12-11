"""
Classical computer-vision detectors for the camera verification stage.

Honesty note, read this before trusting these in production: these are NOT a
trained deep-learning model. Training a real fire/flood/weapon classifier
needs a labeled dataset, a GPU, and real time, none of which this environment
has. What's here instead is:

  - A real pretrained object detector: OpenCV's bundled HOG + Linear SVM
    person detector (cv2.HOGDescriptor_getDefaultPeopleDetector()), which
    ships with OpenCV and needs no extra download. It works well on real
    photographic camera footage.
  - Hand-written classical CV heuristics (HSV color-space thresholds, contour
    shape analysis) for fire, flood, and person-shaped blobs, written by us,
    not learned from data. Fast, zero-cost, explainable, but not as robust as
    a trained model, especially on the clean synthetic demo frames used when
    no real camera feed exists (see sample_frames.py).

This module is intentionally honest about that distinction in its docstrings
and in the `method` field every result carries.
"""

from __future__ import annotations

import base64

import cv2
import numpy as np

Detection = dict  # {"label": str, "bbox": [x, y, w, h], "confidence": float, "method": str}


def decode_image(image_b64: str) -> np.ndarray:
    raw = base64.b64decode(image_b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Could not decode image data")
    return img


def encode_image(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise ValueError("Could not encode image")
    return base64.b64encode(buf.tobytes()).decode("ascii")


# ── Fire detection: HSV color-threshold heuristic ───────────────────────────
def detect_fire(img: np.ndarray) -> tuple[float, list[Detection]]:
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    # Fire/flame colors: warm hues (red-orange-yellow), high saturation, high value.
    lower1 = np.array([0, 90, 140], dtype=np.uint8)
    upper1 = np.array([35, 255, 255], dtype=np.uint8)
    mask = cv2.inRange(hsv, lower1, upper1)
    mask = cv2.medianBlur(mask, 5)

    total_pixels = img.shape[0] * img.shape[1]
    fire_ratio = float(np.count_nonzero(mask)) / total_pixels

    detections: list[Detection] = []
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in contours:
        area = cv2.contourArea(c)
        if area < total_pixels * 0.004:  # ignore tiny speckles
            continue
        x, y, w, h = cv2.boundingRect(c)
        region_conf = min(1.0, (area / total_pixels) * 6.0)
        detections.append({"label": "fire_region", "bbox": [int(x), int(y), int(w), int(h)], "confidence": round(region_conf, 3), "method": "hsv_color_threshold"})

    confidence = min(1.0, fire_ratio * 4.0)
    return round(confidence, 3), detections


# ── Flood detection: water-color + lower-frame coverage heuristic ──────────
def detect_flood(img: np.ndarray) -> tuple[float, list[Detection]]:
    h_total, w_total = img.shape[:2]
    lower_region = img[int(h_total * 0.35):, :]  # floods show up low in frame
    hsv = cv2.cvtColor(lower_region, cv2.COLOR_BGR2HSV)

    # Turbid floodwater: desaturated blue-grey-brown, mid brightness, low texture.
    lower = np.array([5, 15, 50], dtype=np.uint8)
    upper = np.array([130, 140, 200], dtype=np.uint8)
    mask = cv2.inRange(hsv, lower, upper)
    mask = cv2.medianBlur(mask, 7)

    # Low-texture check: water surfaces have low local variance vs. buildings/debris.
    gray = cv2.cvtColor(lower_region, cv2.COLOR_BGR2GRAY)
    texture = cv2.Laplacian(gray, cv2.CV_64F)
    smooth_mask = (np.abs(texture) < 12).astype(np.uint8) * 255
    water_mask = cv2.bitwise_and(mask, smooth_mask)

    total_pixels = lower_region.shape[0] * lower_region.shape[1]
    water_ratio = float(np.count_nonzero(water_mask)) / max(1, total_pixels)

    detections: list[Detection] = []
    contours, _ = cv2.findContours(water_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    y_offset = int(h_total * 0.35)
    for c in contours:
        area = cv2.contourArea(c)
        if area < total_pixels * 0.03:
            continue
        x, y, w, h = cv2.boundingRect(c)
        detections.append({"label": "floodwater_region", "bbox": [int(x), int(y + y_offset), int(w), int(h)], "confidence": round(min(1.0, area / total_pixels * 2.0), 3), "method": "hsv_color_and_texture_threshold"})

    confidence = min(1.0, water_ratio * 1.8)
    return round(confidence, 3), detections


# ── Person detection: pretrained HOG (real photos) + shape-blob backstop ───
_hog = cv2.HOGDescriptor()
_hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())


def detect_people_hog(img: np.ndarray) -> list[Detection]:
    """Real pretrained detector. Reliable on real photographic footage, not on
    flat-colour synthetic illustrations (see detect_people_blobs for those)."""
    rects, weights = _hog.detectMultiScale(img, winStride=(8, 8), padding=(8, 8), scale=1.05)
    out: list[Detection] = []
    for (x, y, w, h), weight in zip(rects, weights):
        out.append({"label": "person", "bbox": [int(x), int(y), int(w), int(h)], "confidence": round(float(min(1.0, max(0.0, weight / 2.0))), 3), "method": "hog_pretrained_svm"})
    return out


def detect_people_blobs(img: np.ndarray, background_bgr: tuple[int, int, int] | None = None) -> list[Detection]:
    """Classical contour/shape heuristic: finds foreground blobs with a
    standing-human aspect ratio. Used as a backstop for clean synthetic demo
    frames where HOG (trained on real photo gradients) won't reliably fire."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Try both polarities, foreground could be darker or lighter than background.
    contours_a, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    contours_b, _ = cv2.findContours(cv2.bitwise_not(thresh), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    total_area = img.shape[0] * img.shape[1]
    out: list[Detection] = []
    for contours in (contours_a, contours_b):
        for c in contours:
            area = cv2.contourArea(c)
            if area < total_area * 0.004 or area > total_area * 0.35:
                continue
            x, y, w, h = cv2.boundingRect(c)
            if w == 0:
                continue
            # Human-scale pixel-size priors for this camera's field of view (a real
            # deployment would calibrate these per camera, same idea, real numbers).
            if not (12 <= w <= 110 and 25 <= h <= 220):
                continue
            aspect = h / w
            posture = "standing" if aspect >= 1.4 else ("lying_down" if aspect <= 0.75 else "crouching")
            # Confidence calibrated against expected human-blob area for this
            # camera's field of view (same calibration idea as the size priors above).
            expected_person_area = 1800.0
            out.append({
                "label": f"person_blob_{posture}",
                "bbox": [int(x), int(y), int(w), int(h)],
                "confidence": round(min(1.0, area / expected_person_area), 3),
                "method": "contour_shape_heuristic",
            })
    return out
