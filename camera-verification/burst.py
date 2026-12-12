"""Burst voting over several frames (spec 7.3 step 4, formula F-06).

A label is accepted only when it appears in at least 3 of 5 frames with a mean
confidence of at least 0.4. Pure functions, no model code, so the rule is testable.
"""

from __future__ import annotations

import cv2
import numpy as np

from analysis import analyze_frame

MIN_FRAMES = 3          # ASSUMPTION from spec F-06
BURST_SIZE = 5
MIN_MEAN_CONF = 0.4

METHODS = {
    "fire": "hsv_color_heuristic",
    "flood": "hsv_lower_frame_heuristic",
    "crowd_disturbance": "yolov4_tiny_coco_person_count",
    "violent_incident": "yolov4_tiny_coco_posture_heuristic",
}


def vote(frame_results: list[dict], min_frames: int = MIN_FRAMES, min_mean_conf: float = MIN_MEAN_CONF) -> dict:
    """frame_results are analyze_frame outputs. Returns the voted verdict."""
    n = len(frame_results)
    by_label: dict[str, list[tuple[int, float]]] = {}
    for idx, r in enumerate(frame_results):
        label = r.get("flagged_type", "none")
        if label != "none":
            by_label.setdefault(label, []).append((idx, float(r.get("confidence", 0.0))))

    accepted = []
    for label, hits in by_label.items():
        mean_conf = sum(c for _, c in hits) / len(hits)
        if len(hits) >= min_frames and mean_conf >= min_mean_conf:
            accepted.append({"label": label, "frames": len(hits), "of": n, "mean_confidence": round(mean_conf, 3),
                             "best_frame": max(hits, key=lambda h: h[1])[0], "method": METHODS.get(label, "unknown")})
    accepted.sort(key=lambda a: (a["frames"], a["mean_confidence"]), reverse=True)

    if not accepted:
        return {"verdict": "none", "confidence": 0.0, "frames_seen": n, "accepted": [], "best_frame": None,
                "people_count": _median_people(frame_results), "requires_human_review": True,
                "chip": f"NO HAZARD CONFIRMED (0 of {n} frames agree)"}
    top = accepted[0]
    return {"verdict": top["label"], "confidence": top["mean_confidence"], "frames_seen": n, "accepted": accepted,
            "best_frame": top["best_frame"], "people_count": _median_people(frame_results),
            "requires_human_review": True,
            "chip": f"{top['label'].upper().replace('_', ' ')} {top['frames']} of {n} frames, {top['mean_confidence']:.2f}"}


def _median_people(rs: list[dict]) -> int:
    counts = sorted(int(r.get("people_count", 0)) for r in rs)
    return counts[len(counts) // 2] if counts else 0


def analyze_burst(frames: list[np.ndarray], scenario_hint: str | None = None) -> dict:
    results = [analyze_frame(f, scenario_hint) for f in frames]
    verdict = vote(results)
    best = verdict["best_frame"] if verdict["best_frame"] is not None else 0
    verdict["annotated_image_b64"] = results[best]["annotated_image_b64"] if results else None
    verdict["method_summary"] = results[0]["method_summary"] if results else ""
    return verdict
