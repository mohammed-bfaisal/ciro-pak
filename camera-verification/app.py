from __future__ import annotations

import os
from typing import Any, Literal

import cv2
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from analysis import analyze_frame
from cameras import nearest_camera
from burst import analyze_burst
from detectors import decode_image, encode_image
from privacy import blur_faces

SAMPLES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "samples")

app = FastAPI(title="CIRO-PAK Camera Verification Agent", version="1.0.0")


class AnalyzeRequest(BaseModel):
    incident_id: str
    lat: float
    lng: float
    city: str | None = None
    # Optional real frame as base64 PNG/JPEG. If omitted, falls back to a
    # bundled synthetic demo frame selected by scenario_hint, since no real
    # camera feed exists in this environment yet.
    image_b64: str | None = None
    scenario_hint: Literal["fire", "flood", "crowd_disturbance", "violent_incident"] | None = None


class CameraVerificationResponse(BaseModel):
    incident_id: str
    camera: dict[str, Any]
    analysis: dict[str, Any]


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "agent_source": "camera-verification-agent"}


@app.get("/cameras")
def list_cameras(city: str | None = None) -> list[dict]:
    from cameras import CAMERAS
    return [c for c in CAMERAS if not city or c["city"] == city] or CAMERAS


@app.post("/analyze", response_model=CameraVerificationResponse)
def analyze(req: AnalyzeRequest) -> CameraVerificationResponse:
    camera = nearest_camera(req.lat, req.lng, city=req.city)
    if camera is None:
        raise HTTPException(status_code=404, detail="No camera found")

    if req.image_b64:
        img = decode_image(req.image_b64)
    else:
        if not req.scenario_hint:
            raise HTTPException(status_code=400, detail="image_b64 or scenario_hint is required (no real camera feed configured, falls back to a demo frame)")
        sample_path = os.path.join(SAMPLES_DIR, f"{req.scenario_hint}.png")
        img = cv2.imread(sample_path)
        if img is None:
            raise HTTPException(status_code=500, detail=f"Demo frame missing for scenario {req.scenario_hint}, run sample_frames.py")

    result = analyze_frame(img, scenario_hint=req.scenario_hint)
    return CameraVerificationResponse(incident_id=req.incident_id, camera=camera, analysis=result)


class BurstRequest(BaseModel):
    incident_id: str
    lat: float
    lng: float
    city: str | None = None
    frames_b64: list[str]
    scenario_hint: Literal["fire", "flood", "crowd_disturbance", "violent_incident"] | None = None


@app.post("/analyze_burst")
def analyze_burst_endpoint(req: BurstRequest) -> dict:
    """Burst voting (F-06). Faces in the returned frame are blurred first (spec 7.6)."""
    if not 1 <= len(req.frames_b64) <= 10:
        raise HTTPException(status_code=400, detail="send between 1 and 10 frames")
    camera = nearest_camera(req.lat, req.lng, city=req.city)
    if camera is None:
        raise HTTPException(status_code=404, detail="No camera found")
    # Blur the input frames before analysis so no unblurred face is ever drawn on or returned.
    frames = [blur_faces(decode_image(b))[0] for b in req.frames_b64]
    verdict = analyze_burst(frames, scenario_hint=req.scenario_hint)
    return {"incident_id": req.incident_id, "camera": camera, "analysis": verdict}
