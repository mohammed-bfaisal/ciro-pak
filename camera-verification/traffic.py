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
    widths: list[float] = field(default_factory=list)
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
                if d <= max(self.max_jump, 0.8 * tr.box[2]):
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
            tr.widths.append(tr.box[2])
            out.append(tr)
        for i in unmatched:
            if i in used_d:
                continue
            tr = Track(self.next_id, dets[i]["label"], box=dets[i]["box"])
            self.next_id += 1
            cx, cy = centre(tr.box)
            tr.hist.append((t, cx, cy))
            tr.widths.append(tr.box[2])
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


# Typical real widths in metres. Used when the camera looks along the road and one scale does not fit.
REAL_WIDTH_M = {"car": 1.8, "truck": 2.5, "bus": 2.55, "motorbike": 0.8, "bicycle": 0.6}


def _slope(ts: list[float], vs: list[float]) -> float:
    n = len(ts)
    mt, mv = sum(ts) / n, sum(vs) / n
    den = sum((t - mt) ** 2 for t in ts)
    return 0.0 if den == 0 else sum((t - mt) * (v - mv) for t, v in zip(ts, vs)) / den


def depth_speed_kmh(tr: "Track", frame_w: float, real_w: float, window_s: float = 1.2, hfov_deg: float = 60.0) -> float | None:
    """Ground speed from a camera that looks along the road. Distance comes from box width (Z = f W / w),
    sideways position from the box centre. Slopes are least squares over the last window_s seconds.
    The focal length is a guess from an assumed field of view, so treat the result as a rough guide."""
    if len(tr.hist) < 4:
        return None
    t1 = tr.hist[-1][0]
    pts = [(h, w) for h, w in zip(tr.hist, tr.widths) if t1 - h[0] <= window_s and w > 4]
    if len(pts) < 4 or pts[-1][0][0] - pts[0][0][0] < 0.5:
        return None
    f = 0.5 * frame_w / math.tan(math.radians(hfov_deg / 2))
    ts = [p[0][0] for p in pts]
    zs = [f * real_w / p[1] for p in pts]
    xs = [(p[0][1] - frame_w / 2) * z / f for p, z in zip(pts, zs)]
    return math.hypot(_slope(ts, zs), _slope(ts, xs)) * 3.6


def build_timeline(frames: list[tuple[float, list[dict]]], metres_per_px: float | None, meta: dict) -> dict:
    """frames are (t_seconds, detections). Returns the JSON the console overlays on the video.
    With metres_per_px None the scale comes from each vehicle's own box width (see REAL_WIDTH_M), which
    copes with perspective but is only a rough guide."""
    tracker = Tracker()
    out_frames = []
    for t, dets in frames:
        boxes = []
        for tr in tracker.update(t, dets):
            if metres_per_px is not None:
                kmh = speed_kmh(tr.hist, metres_per_px)
            else:
                kmh = depth_speed_kmh(tr, float(meta.get("width", 960)), REAL_WIDTH_M.get(tr.label, 1.8))
            boxes.append({"id": tr.id, "label": tr.label, "box": [round(v, 1) for v in tr.box],
                          "kmh": None if kmh is None else round(kmh, 1)})
        out_frames.append({"t": round(t, 3), "boxes": boxes})
    smooth_speeds(out_frames)
    return {**meta, "metres_per_px": metres_per_px, "frames": out_frames}


def smooth_speeds(frames: list[dict], window: int = 9, cap_kmh: float = 150.0) -> None:
    """Rolling median of each vehicle's speed. Removes single frame spikes from box jitter."""
    hist: dict[int, list[float]] = {}
    for f in frames:
        for b in f["boxes"]:
            if b["kmh"] is None:
                continue
            h = hist.setdefault(b["id"], [])
            if b["kmh"] > cap_kmh:  # box jitter, not a real speed
                b["kmh"] = None
                continue
            h.append(b["kmh"])
            recent = sorted(h[-window:])
            b["kmh"] = round(recent[len(recent) // 2], 1)


def auto_limit(timeline: dict, min_samples: int = 15, pct: float = 0.95) -> float:
    """A demo speed limit for a clip, so the scene has one vehicle that clearly exceeds it.
    Set at the 90th percentile of the vehicles' typical speeds, rounded up to 5 km/h."""
    per: dict[int, list[float]] = {}
    for f in timeline["frames"]:
        for b in f["boxes"]:
            if b["kmh"] is not None:
                per.setdefault(b["id"], []).append(b["kmh"])
    meds = sorted(sorted(v)[len(v) // 2] for v in per.values() if len(v) >= min_samples)
    if not meds:
        return 50.0
    p = meds[min(len(meds) - 1, int(len(meds) * pct))]
    return float(max(10, math.ceil(p / 5) * 5))
