#!/usr/bin/env python3
"""Turn a traffic CCTV clip into the timeline JSON the console overlays.

Real clip:  python analyze_clip.py clip.mp4 --out ../public/demo/traffic.json --ref-px 100,400,500,400 --ref-m 20
Simulated:  python analyze_clip.py --simulate --out-video ../public/demo/traffic-sim.mp4 --out ../public/demo/traffic-sim.json
The simulated clip is SYNTHETIC (drawn boxes on a road), labelled as such in the video and the JSON.
Speeds are estimates from one metres per pixel scale. They ignore perspective, so treat them as approximate.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from traffic import auto_limit, build_timeline, scale_from_reference  # noqa: E402

W, H, FPS, SECS = 640, 360, 10, 14
# metres per pixel for the simulated road. 640 px is about 48 m of road.
SIM_SCALE = 0.075


def simulated_vehicles() -> list[dict]:
    """Ground truth. kmh is the true speed, used only to make the clip and to check the estimator."""
    lanes = [(110, "car", 40, 54, 0), (150, "truck", 52, 30, 3), (215, "car", 42, 118, 1), (255, "bus", 60, 36, 6), (190, "car", 40, 45, 8)]
    out = []
    for y, label, w, kmh, start in lanes:
        out.append({"y": y, "label": label, "w": w, "h": 22 if label == "car" else 28, "kmh": kmh, "start": start, "dir": 1 if y < 200 else -1})
    return out


def simulate(path_video: str) -> tuple[list[tuple[float, list[dict]]], list[dict]]:
    vs = simulated_vehicles()
    vw = cv2.VideoWriter(path_video, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    frames = []
    for i in range(FPS * SECS):
        t = i / FPS
        img = np.full((H, W, 3), (46, 46, 46), np.uint8)
        cv2.rectangle(img, (0, 90), (W, 285), (70, 70, 70), -1)
        cv2.line(img, (0, 188), (W, 188), (200, 200, 200), 2)
        dets = []
        for v in vs:
            if t < v["start"]:
                continue
            px_s = v["kmh"] / 3.6 / SIM_SCALE
            d = (t - v["start"]) * px_s
            x = -v["w"] + d if v["dir"] == 1 else W - d
            if x > W or x + v["w"] < 0:
                continue
            col = {"car": (200, 160, 60), "truck": (80, 120, 200), "bus": (60, 180, 220)}[v["label"]]
            cv2.rectangle(img, (int(x), v["y"]), (int(x + v["w"]), v["y"] + v["h"]), col, -1)
            dets.append({"label": v["label"], "box": [float(x), float(v["y"]), float(v["w"]), float(v["h"])]})
        cv2.putText(img, "SIMULATED FOOTAGE (synthetic)", (10, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (80, 220, 255), 2)
        cv2.putText(img, "CAM SIM-01", (10, 345), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (230, 230, 230), 1)
        vw.write(img)
        frames.append((t, dets))
    vw.release()
    # Browsers cannot play MPEG-4 part 2. Re-encode to H.264 when ffmpeg is there.
    import shutil, subprocess
    if shutil.which('ffmpeg'):
        tmp = path_video + '.h264.mp4'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path_video, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp], check=True)
        os.replace(tmp, path_video)
    return frames, vs


def analyse_real(path: str, step: int) -> list[tuple[float, list[dict]]]:
    from detectors import detect_people_yolo
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    frames, i = [], 0
    while True:
        ok, img = cap.read()
        if not ok:
            break
        if i % step == 0:
            dets = [{"label": d["label"], "box": [float(v) for v in d["bbox"]]} for d in detect_people_yolo(img)]
            frames.append((i / fps, dets))
        i += 1
    cap.release()
    return frames


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video", nargs="?")
    ap.add_argument("--out", required=True)
    ap.add_argument("--simulate", action="store_true")
    ap.add_argument("--out-video")
    ap.add_argument("--ref-px", help="x1,y1,x2,y2 of two points a known distance apart")
    ap.add_argument("--ref-m", type=float)
    ap.add_argument("--limit", type=float, default=None, help="speed limit km/h, default is a demo limit picked from the clip")
    ap.add_argument("--credit", default="", help="who made the clip, for the on screen credit")
    ap.add_argument("--step", type=int, default=3, help="analyse every Nth frame")
    a = ap.parse_args()
    if a.simulate:
        frames, _ = simulate(a.out_video)
        scale, meta = SIM_SCALE, {"source": "simulated", "label": "SIMULATED FOOTAGE", "width": W, "height": H}
    else:
        if not a.video:
            ap.error("give a video, or use --simulate")
        if a.ref_px and a.ref_m:
            x1, y1, x2, y2 = (float(v) for v in a.ref_px.split(","))
            scale = scale_from_reference((x1, y1), (x2, y2), a.ref_m)
        else:
            scale = None  # per vehicle scale from box width
        cap = cv2.VideoCapture(a.video)
        meta = {"source": "real", "label": os.path.basename(a.video), "width": int(cap.get(3)), "height": int(cap.get(4))}
        cap.release()
        frames = analyse_real(a.video, a.step)
    tl = build_timeline(frames, scale, {**meta, "limit_kmh": a.limit or 0, "credit": a.credit})
    if not a.limit:
        tl["limit_kmh"] = auto_limit(tl)
        tl["limit_note"] = "Demo limit picked from this clip's typical speeds, not a legal limit."
    with open(a.out, "w") as f:
        json.dump(tl, f, separators=(",", ":"))
    print("wrote", a.out, len(tl["frames"]), "frames")


if __name__ == "__main__":
    main()
