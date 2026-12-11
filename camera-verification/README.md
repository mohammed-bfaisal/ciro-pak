# Camera Verification Agent

Standalone service implementing Zaryab's proposal section 3.6 (camera-based
visual verification): pull the nearest CCTV camera to an incident, run
computer vision on the frame, return bounding boxes + a flag + a confidence
score, always routed to a human operator (never auto-dispatches from vision
alone, matching the proposal's own caveat about AI mistakes from fog/night/
smoke etc.).

## What this actually is, read before trusting it

This is **not** a trained deep-learning model. There was no labeled dataset,
GPU, or training time available in this environment. What's here instead,
and genuinely working:

- `cv2.HOGDescriptor_getDefaultPeopleDetector()` — OpenCV's real, pretrained
  person detector, bundled with the library. Works on real photographic
  footage.
- Hand-written classical CV heuristics in `detectors.py` (HSV color
  thresholds for fire/flood, contour shape analysis for person-shaped blobs)
  calibrated with simple, stated pixel-size and color-range priors. Fast,
  explainable, zero external cost, but meaningfully weaker than a trained
  model, especially against anything that isn't one of the four demo frames.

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
