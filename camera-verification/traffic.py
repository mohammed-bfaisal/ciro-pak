"""Vehicle tracking and speed estimate for CCTV clips (flow for the speeding demo).

Pure functions. Detection comes from outside (YOLOv4-tiny in analyze_clip.py, or ground truth in the simulated clip).
Speed uses one fixed metres per pixel scale along the road, so it is an ESTIMATE that ignores perspective.
Calibrate with a known distance in the frame (see scale_from_reference). Expect error of 10 to 25 percent on real clips.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math

VEHICLE_LABELS = {"car", "truck", "bus", "motorbike", "bicycle"}


def iou(a: list[float], b: list[float]) -> float:
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    ih = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = iw * ih
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def centre(b: list[float]) -> tuple[float, float]:
    return b[0] + b[2] / 2, b[1] + b[3] / 2


def scale_from_reference(p1: tuple[float, float], p2: tuple[float, float], metres: float) -> float:
    """Metres per pixel from two points in the frame that are a known distance apart."""
    px = math.dist(p1, p2)
    if px <= 0 or metres <= 0:
        raise ValueError("reference points must differ and the distance must be positive")
    return metres / px


@dataclass
class Track:
    id: int
    label: str
    hist: list[tuple[float, float, float]] = field(default_factory=list)   # (t, cx, cy)
    box: list[float] = field(default_factory=list)
    missed: int = 0


class Tracker:
    """Greedy IoU then centre distance matching. Enough for a fixed camera and light traffic."""

    def __init__(self, max_missed: int = 5, min_iou: float = 0.1, max_jump_px: float = 45.0) -> None:
        self.tracks: dict[int, Track] = {}
        self.next_id = 1
        self.max_missed, self.min_iou, self.max_jump = max_missed, min_iou, max_jump_px

    @staticmethod
    def predict(tr: "Track", t: float) -> tuple[float, float]:
        """Constant velocity guess of where the track is at time t."""
        if len(tr.hist) < 2:
            return tr.hist[-1][1], tr.hist[-1][2]
        t0, x0, y0 = tr.hist[-2]
        t1, x1, y1 = tr.hist[-1]
        dt = t1 - t0
        if dt <= 0:
            return x1, y1
        f = (t - t1) / dt
        return x1 + (x1 - x0) * f, y1 + (y1 - y0) * f

    def update(self, t: float, dets: list[dict]) -> list[Track]:
        """dets are {'label','box':[x,y,w,h]}. Returns the tracks matched or created this frame."""
        dets = [d for d in dets if d["label"] in VEHICLE_LABELS]
        unmatched = list(range(len(dets)))
        out: list[Track] = []
        pairs = []
        for tid, tr in self.tracks.items():
            px, py = self.predict(tr, t)
            for i in unmatched:
                cx, cy = centre(dets[i]["box"])
                d = math.dist((px, py), (cx, cy))
                if d <= self.max_jump:
                    pairs.append((d, 0.0 if tr.label == dets[i]["label"] else 1.0, tid, i))
        used_t, used_d = set(), set()
        for _d, _l, tid, i in sorted(pairs, key=lambda p: (p[0] + 30 * p[1], p[2], p[3])):
            if tid in used_t or i in used_d:
                continue
            used_t.add(tid); used_d.add(i)
            tr = self.tracks[tid]
            tr.box = dets[i]["box"]; tr.missed = 0
            cx, cy = centre(tr.box)
            tr.hist.append((t, cx, cy))
            out.append(tr)
        for i in unmatched:
            if i in used_d:
                continue
            tr = Track(self.next_id, dets[i]["label"], box=dets[i]["box"])
            self.next_id += 1
            cx, cy = centre(tr.box)
            tr.hist.append((t, cx, cy))
            self.tracks[tr.id] = tr
            out.append(tr)
        for tid in list(self.tracks):
            if tid not in used_t and all(tid != o.id for o in out):
                self.tracks[tid].missed += 1
                if self.tracks[tid].missed > self.max_missed:
                    del self.tracks[tid]
        return out


def speed_kmh(hist: list[tuple[float, float, float]], metres_per_px: float, window_s: float = 0.6) -> float | None:
    """Speed over the last window_s seconds. None when there is not enough history."""
    if len(hist) < 2:
        return None
    t1, x1, y1 = hist[-1]
    base = next((h for h in hist if t1 - h[0] <= window_s), hist[0])
    if t1 - base[0] < 0.2:
        return None
    d_px = math.dist((x1, y1), (base[1], base[2]))
    return d_px * metres_per_px / (t1 - base[0]) * 3.6


def build_timeline(frames: list[tuple[float, list[dict]]], metres_per_px: float, meta: dict) -> dict:
    """frames are (t_seconds, detections). Returns the JSON the console overlays on the video."""
    tracker = Tracker()
    out_frames = []
    for t, dets in frames:
        boxes = []
        for tr in tracker.update(t, dets):
            kmh = speed_kmh(tr.hist, metres_per_px)
            boxes.append({"id": tr.id, "label": tr.label, "box": [round(v, 1) for v in tr.box],
                          "kmh": None if kmh is None else round(kmh, 1)})
        out_frames.append({"t": round(t, 3), "boxes": boxes})
    return {**meta, "metres_per_px": metres_per_px, "frames": out_frames}
