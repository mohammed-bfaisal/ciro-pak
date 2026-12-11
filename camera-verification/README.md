# Camera Verification Agent

Standalone service implementing Zaryab's proposal section 3.6 (camera-based
visual verification): pull the nearest CCTV camera to an incident, run
computer vision on the frame, return bounding boxes + a flag + a confidence
score, always routed to a human operator (never auto-dispatches from vision
alone, matching the proposal's own caveat about AI mistakes from fog/night/
smoke etc.).

## What this actually is, read before trusting it

- **People and vehicles: a real trained deep neural network.**
  `detect_people_yolo()` runs YOLOv4-tiny, trained on the full 80-class
  MS-COCO dataset by AlexeyAB/darknet. Weights (`models/yolov4-tiny.weights`,
  24MB) are the project's real published release, loaded with
  `cv2.dnn.readNetFromDarknet` — no torch/tensorflow dependency, which
  matters in a bandwidth-constrained environment (a torch+ultralytics
  install for an equivalent YOLOv8 model timed out twice at ~540MB; this
  model is 24MB and installs in seconds). Verified against real photos (not
  synthetic frames): correctly found 6 real people in a real ShanghaiTech
  crowd-counting photo with genuine confidence scores (0.36-0.52), something
  the old contour-blob heuristic could never do reliably. Runs in
  50-250ms/frame on CPU, no GPU needed.
- **Fire and flood: still hand-written HSV color-threshold heuristics**, in
  `detect_fire()` / `detect_flood()`. This is a real, confirmed limitation,
  not a decision we're happy with: COCO has no fire/flood class, so a
  COCO-pretrained detector has nothing to say about them. Real pretrained
  fire-detection weights exist, but every lightweight one we could find
  (YOLOv8 fire/smoke models) is hosted on Hugging Face, which this
  environment's network allowlist blocks; a real trained YOLOv3 fire model
  we did find on GitHub (OlafenwaMoses/FireNET) needs a TensorFlow/Keras/
  ImageAI stack too large to install here in reasonable time. Tested the
  heuristic against a real fire photo and a real frame pulled from a real
  fire video: it correctly flags clear, saturated flame color, but misfires
  on skin tones and warm lighting in ordinary photos (confirmed: flagged a
  real crowd photo as fire). Tightening the HSV range to cut that false
  positive also cuts true detections on the real fire photos we tested
  against — this needs an actual trained classifier to fix properly, not a
  threshold tweak.
- `detect_people_hog()` (OpenCV's older pretrained HOG+SVM person detector)
  and `detect_people_blobs()` (the old contour-shape heuristic) are kept only
  as fallbacks for the flat-color synthetic demo frames, which the COCO-
  trained network was never meant to recognize.

Every detection result carries a `method` field saying exactly which of
these produced it, so nothing is presented as more than it is.

## Demo frames, not real footage

`sample_frames.py` generates four synthetic scenario frames (fire, flood,
crowd_disturbance, violent_incident) with plain code, not real CCTV footage.
Two reasons: this bridged dev VM's network allowlist doesn't reach image
hosts (verified: PyPI works, Wikimedia Commons doesn't), and scraping
arbitrary "stock footage" off the open web raises its own licensing
questions. The `violent_incident` frame is a flat-color silhouette scene (a
person-shaped blob lying down next to standing ones), deliberately with no
blood or gore, used only to exercise the posture heuristic. Swap these for
real camera frames in a real deployment; the detector code doesn't change.

## Run it

```bash
cd camera-verification
pip install -r requirements.txt
python sample_frames.py          # generates samples/*.png once
uvicorn app:app --host 0.0.0.0 --port 8200 --reload
```

## Endpoints

- `POST /analyze` — body `{incident_id, lat, lng, city?, image_b64?, scenario_hint?}`.
  Finds the nearest seeded CCTV camera, loads `image_b64` if given, else the
  bundled demo frame for `scenario_hint`, runs the detectors, returns
  `{camera, analysis}`. `analysis.flagged_type` is computed from what the
  detectors actually found, **not** rubber-stamped from `scenario_hint` — if
  they disagree, `hint_mismatch: true` says so.
- `GET /cameras?city=` — lists the seeded camera registry.
- `GET /health`

## Scoring/flagging logic

1. Fire-colored pixel ratio ≥ 0.40 → `fire`
2. else water-colored, low-texture pixel ratio ≥ 0.40 → `flood`
3. else a lying-down person-blob next to standing ones → `violent_incident`
4. else ≥ 4 standing person-blobs/HOG detections → `crowd_disturbance`
5. else a lying-down blob alone → `violent_incident` (lower confidence)
6. else `none`

`requires_human_review` is always `true`. This agent flags, it never
dispatches on its own.

## Tests

```bash
python -m pytest tests/ -v
```
