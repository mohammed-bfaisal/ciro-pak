"""Combines the individual detectors into one flagged verdict, and draws the
bounding-box overlay the frontend displays. The flag is computed from what the
detectors actually found, not rubber-stamped from whatever scenario_hint the
caller passed in, consistent with the rest of CIRO-PAK's "never rubber-stamp"
design (see verification-agent/scoring.py and the orchestrator's own
no-fallback rule for the verification agent).
"""

from __future__ import annotations

import cv2
import numpy as np

from detectors import detect_fire, detect_flood, detect_people_blobs, detect_people_hog, detect_people_yolo, encode_image

BOX_COLORS = {
    "fire_region": (0, 140, 255),
    "floodwater_region": (255, 170, 0),
    "person": (0, 220, 0),
    "person_standing": (0, 220, 0),
    "person_crouching": (0, 220, 180),
    "person_lying_down": (0, 0, 255),
    "person_blob_standing": (0, 220, 0),
    "person_blob_crouching": (0, 220, 180),
    "person_blob_lying_down": (0, 0, 255),
    "car": (255, 140, 0),
    "truck": (255, 140, 0),
    "bus": (255, 140, 0),
    "motorbike": (255, 140, 0),
    "bicycle": (255, 140, 0),
}


def _draw_detections(img: np.ndarray, detections: list[dict]) -> np.ndarray:
    annotated = img.copy()
    for det in detections:
        x, y, w, h = det["bbox"]
        color = BOX_COLORS.get(det["label"], (255, 255, 255))
        cv2.rectangle(annotated, (x, y), (x + w, y + h), color, 2)
        label_text = f"{det['label']} {det['confidence']:.2f}"
        (tw, th), _ = cv2.getTextSize(label_text, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        cv2.rectangle(annotated, (x, max(0, y - th - 6)), (x + tw + 4, y), color, -1)
        cv2.putText(annotated, label_text, (x + 2, max(12, y - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
    return annotated


def analyze_frame(img: np.ndarray, scenario_hint: str | None = None) -> dict:
    fire_conf, fire_dets = detect_fire(img)
    flood_conf, flood_dets = detect_flood(img)

    # Real trained deep network (YOLOv4-tiny/COCO) is the primary person
    # detector. The old contour-blob heuristic is kept only as a fallback for
    # flat-color synthetic frames the real network wasn't trained to see
    # (see sample_frames.py) - it never runs when YOLO already found people.
    yolo_results = detect_people_yolo(img)
    yolo_people = [d for d in yolo_results if d["label"].startswith("person")]
    vehicles = [d for d in yolo_results if not d["label"].startswith("person")]
    all_people = yolo_people if yolo_people else detect_people_blobs(img)

    standing = [p for p in all_people if "lying_down" not in p["label"]]
    lying = [p for p in all_people if "lying_down" in p["label"]]

    flagged_type = "none"
    confidence = 0.0
    notes = "No hazard pattern matched detector thresholds."

    if fire_conf >= 0.40:
        flagged_type, confidence = "fire", fire_conf
        notes = f"Fire-colored region covers a significant portion of frame (score {fire_conf})."
    elif flood_conf >= 0.40:
        flagged_type, confidence = "flood", flood_conf
        notes = f"Low-texture water-colored region detected in lower frame (score {flood_conf})."
    elif lying and standing:
        flagged_type, confidence = "violent_incident", max(p["confidence"] for p in lying)
        notes = "A person-shaped blob in a non-standing (lying) posture detected alongside standing figures. This is a shape heuristic only, not a weapon or injury classifier, always routed to a human operator."
    elif len(standing) >= 4:
        flagged_type, confidence = "crowd_disturbance", min(1.0, len(standing) / 6.0)
        notes = f"{len(standing)} person-shaped figures detected clustered in frame."
    elif lying:
        flagged_type, confidence = "violent_incident", max(p["confidence"] for p in lying)
        notes = "A single non-standing person-shaped blob detected, flagged for human review."

    hint_mismatch = bool(scenario_hint and scenario_hint != flagged_type and flagged_type != "none")

    all_detections = fire_dets + flood_dets + all_people + vehicles
    annotated = _draw_detections(img, all_detections)

    return {
        "flagged_type": flagged_type,
        "confidence": round(confidence, 3),
        "requires_human_review": True,  # every camera-based flag always routes to an operator, no auto-dispatch from vision alone
        "detections": all_detections,
        "people_count": len(all_people),
        "notes": notes,
        "scenario_hint": scenario_hint,
        "hint_mismatch": hint_mismatch,
        "annotated_image_b64": encode_image(annotated),
        "method_summary": "yolov4_tiny_coco_pretrained (real trained deep network, people+vehicles) + hsv_color_heuristics (fire/flood, no trained model reachable, see detectors.py docstring)",
    }
