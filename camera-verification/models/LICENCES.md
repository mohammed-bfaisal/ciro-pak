# Model licences (T-31, spec 7.4, Q-02)

Reviewed 12 Dec 2026 by reading public model cards. The sandbox has no route to Hugging Face, so no weights were downloaded or tested here. Every row below is a candidate, not an installed model.

| Model | Detects | Format and size | Licence on the card | Verdict |
|---|---|---|---|---|
| YOLOv4-tiny (installed, `yolov4-tiny.weights`) | People and vehicles (COCO) | Darknet via cv2.dnn | YOLOv4 repo licence, see upstream | Keep. No fire class. |
| pyronear/yolo11s_sensitive-detector | Wildfire smoke | ONNX CPU, 1024 px | AGPL-3.0 | Usable for a demo only. AGPL reaches any service that exposes it over a network, so the team must publish the service source or avoid it. Flag for the team. |
| fireviewer/rtdetr-v2-r50-fire-smoke | Smoke and flame | Transformers, RT-DETRv2 R50 | Base model Apache-2.0. The adaptation corpus mixes licences. | Check the corpus list before use. |
| fireviewer/rf-detr-large-ground-fire-smoke-v2 | Smoke and flame, ground view | ONNX, 512 px input | Card not readable here | Unknown. Open the card and read the licence first. |
| TommyNgx/YOLOv10-Fire-and-Smoke-Detection | Fire and smoke | PyTorch only | Apache-2.0 on the discussions page. Gated access. | Needs login and a PyTorch to ONNX export. Check that the licence is consistent, since it descends from Ultralytics weights. |
| rabahdev/fire-smoke-yolov8n | Fire and smoke (D-Fire) | PyTorch | AGPL-3.0 | Same limits as Pyronear. |

## Decision (ASSUMPTION until the team confirms)

1. Ship with the classical heuristic detectors already in `detectors.py`. They carry no model licence.
2. The ONNX detector slot is not coded yet. Output decoding differs per model and cannot be tested without weights. Once a model is chosen, add it behind `CIRO_FIRE_MODEL` (a local `.onnx` path) and keep the heuristic path when it is unset or missing.
3. The team picks one model, downloads it on a machine with network access, records its SHA-256 below, and confirms the licence on the card. Nothing is committed to git.
4. Any AGPL model stays out of the repo and out of any hosted build. It runs locally for the demo only, and the demo notes say so.

## Installed model record

| File | SHA-256 | Source URL | Licence confirmed by | Date |
|---|---|---|---|---|
| none yet | | | | |
