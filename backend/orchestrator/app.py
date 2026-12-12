from __future__ import annotations

import base64

import asyncio
import os
import uuid
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import (
    Depends,
    FastAPI,
    Header,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .config import OrchestratorSettings, get_settings
from .database import OrchestratorDatabase
from .models import (
    DispatchRequest,
    PipelineWsEvent,
    RejectRequest,
    VerificationRequest,
    utc_now_iso,
)
from .services import camera_catalog
from .services.watch import WatchLoop
from .services.camera_verification_client import CameraVerificationClient, CameraVerificationUnavailableError
from .services.pipeline import PipelineOrchestrator
from .services.resource_dispatcher import ResourceDispatcher
from .services.storage import CONTENT_TYPE_TO_EXT, RecordingStorage
from .services.verification_agent import VerificationClient
from .services.whisper_worker import WhisperUnavailableError, WhisperWorker
from .services.proxy_routes import build_router as build_proxy_router
from .ops_adapter import OpsAdapter
from .ops_bus import OpsBus
from .ws_manager import WebSocketManager


class RuntimeConfigUpdate(BaseModel):
    require_human_approval: bool | None = None
    default_city: str | None = None


class CameraCheckRequest(BaseModel):
    incident_id: str
    lat: float
    lon: float
    city: str | None = None
    scenario_hint: str | None = None

class CameraFeedback(BaseModel):
    incident_id: str
    camera_id: str
    matches: bool


def require_token(x_api_token: str | None = Header(default=None)) -> None:
    """Shared secret for calls that change state. Off when API_TOKEN is not set, so local demos stay simple."""
    import hmac
    want = (os.getenv("API_TOKEN") or "").strip()
    if want and not hmac.compare_digest(want, x_api_token or ""):
        raise HTTPException(status_code=401, detail="Missing or wrong X-API-Token")


def create_app(
    settings: OrchestratorSettings | None = None,
    whisper_worker: WhisperWorker | None = None,
    verification_client: VerificationClient | None = None,
    camera_verification_client: CameraVerificationClient | None = None,
) -> FastAPI:
    cfg = settings or get_settings()
    cfg.ensure_dirs()

    db = OrchestratorDatabase(cfg.db_path, cfg.seed_resources_path)
    ws_manager = WebSocketManager()
    ops_bus = OpsBus(validate=bool(os.environ.get("CIRO_VALIDATE_OPS_EVENTS")))
    ws_manager.add_listener(OpsAdapter(ops_bus).handle)
    storage = RecordingStorage(cfg.storage_dir / "recordings")
    whisper = whisper_worker or WhisperWorker(
        mode=cfg.whisper_mode,
        worker_url=cfg.whisper_worker_url,
        model_name=cfg.whisper_model,
        openai_api_key=cfg.openai_api_key,
        groq_api_key=cfg.groq_api_key,
    )
    verifier = verification_client or VerificationClient(
        agent_url=cfg.verification_agent_url,
        threshold=cfg.verification_threshold,
        timeout_seconds=cfg.verification_timeout_seconds,
        openrouter_api_key=cfg.openrouter_api_key,
        openrouter_model=cfg.openrouter_model,
    )
    dispatcher = ResourceDispatcher(db=db, route_backend_url=cfg.route_backend_url)
    camera_verifier = camera_verification_client or CameraVerificationClient(
        agent_url=cfg.camera_verification_agent_url,
        timeout_seconds=cfg.camera_verification_timeout_seconds,
    )
    orchestrator = PipelineOrchestrator(
        db=db,
        ws_manager=ws_manager,
        storage=storage,
        whisper=whisper,
        verifier=verifier,
        dispatcher=dispatcher,
        default_city=cfg.default_city,
        twilio_account_sid=cfg.twilio_account_sid,
        twilio_auth_token=cfg.twilio_auth_token,
        require_human_approval=cfg.require_human_approval,
        camera_verifier=camera_verifier,
    )

    watch_holder: dict[str, Any] = {"loop": None}

    async def _watch_analyse(cam: dict[str, Any]) -> dict[str, Any]:
        """Fetch one snapshot from the camera's own feed and analyse it. Cameras without a feed url are skipped by raising."""
        import base64
        import httpx
        if not cam.get("feed_url"):
            raise RuntimeError("no feed_url, nothing to sample")
        async with httpx.AsyncClient(timeout=4.0) as client:      # FR-CAM-003 per camera timeout
            r = await client.get(cam["feed_url"])
            r.raise_for_status()
        res = await camera_verifier.analyze(f"watch-{cam['id']}", cam["lat"], cam["lon"], city=cam.get("city"),
                                            image_b64=base64.b64encode(r.content).decode())
        return res.get("analysis", res)

    async def _watch_emit(sug: dict[str, Any]) -> None:
        await ops_bus.emit("live", "suggestion.created", suggestion=sug)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        task = None
        if os.environ.get("CIRO_WATCH") == "1" and camera_verifier.enabled:
            loop = WatchLoop(camera_catalog.load(), _watch_analyse, _watch_emit)
            watch_holder["loop"] = loop
            task = asyncio.create_task(loop.run())
        yield
        if task:
            watch_holder["loop"].stop()
            task.cancel()
        db.close()

    app = FastAPI(
        title="CIRO-PAK Live Agentic Pipeline Orchestrator",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.allowed_origins,
        allow_origin_regex=r"^(http://(localhost|127\.0\.0\.1):\d+|capacitor://localhost|https://localhost|https://ciro-[a-z0-9-]+\.([a-z0-9-]+\.)?run\.app|https://ciro-[a-z0-9-]+\.(vercel|web)\.app)$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.settings = cfg
    app.state.db = db
    app.include_router(build_proxy_router())
    app.state.ws_manager = ws_manager
    app.state.ops_bus = ops_bus
    app.state.storage = storage
    app.state.whisper = whisper
    app.state.verifier = verifier
    app.state.dispatcher = dispatcher
    app.state.orchestrator = orchestrator

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        resources = db.list_resources()
        available_count = sum(1 for r in resources if r.status == "available")
        return {
            "status": "ok",
            "service": "ciro-orchestrator",
            "timestamp": utc_now_iso(),
            "features": {
                "weatherProxy": bool(os.getenv("WEATHER_API_KEY")),
                "trafficProxy": False,
                "routingProxy": True,
                "openrouterProxy": bool(cfg.openrouter_api_key),
            },
            "phone": {
                "provider": "twilio_sip",
                "phoneNumber": cfg.twilio_phone_number,
                "twilioConfigured": bool(cfg.twilio_account_sid and cfg.twilio_auth_token),
            },
            "whisper": {
                "mode": cfg.whisper_mode,
                "model": cfg.whisper_model,
                "remoteWorkerUrl": bool(cfg.whisper_worker_url),
                "cloudKeyConfigured": bool(cfg.openai_api_key or cfg.groq_api_key),
            },
            "verification": {
                "mode": "external" if cfg.verification_agent_url else "zaryab_compatible_local",
                "agentUrl": cfg.verification_agent_url,
                "threshold": cfg.verification_threshold,
            },
            "dispatch": {
                "totalResources": len(resources),
                "availableResources": available_count,
                "requireHumanApproval": orchestrator.require_human_approval,
                "defaultCity": orchestrator.default_city,
            },
            "websocketClients": ws_manager.client_count,
        }

    @app.patch("/api/config", dependencies=[Depends(require_token)])
    async def update_config(body: RuntimeConfigUpdate) -> dict[str, Any]:
        if body.require_human_approval is not None:
            orchestrator.require_human_approval = body.require_human_approval
        if body.default_city is not None:
            orchestrator.default_city = body.default_city
        return {
            "requireHumanApproval": orchestrator.require_human_approval,
            "defaultCity": orchestrator.default_city,
        }

    # ─── Twilio / SIP Incoming Call & Recording Webhooks ──────────────────────
    @app.post("/api/calls/twilio/voice")
    async def twilio_voice_webhook(
        request: Request,
        city: str | None = Query(default=None),
    ) -> Response:
        form = await request.form()
        call_id = str(form.get("CallSid") or f"call-{uuid.uuid4().hex[:10]}")
        caller = str(form.get("From") or "unknown")
        called = str(form.get("To") or cfg.twilio_phone_number)

        await orchestrator.handle_call_connected(
            call_id=call_id,
            caller_number=caller,
            called_number=called,
            city=city or orchestrator.default_city,
            provider="twilio",
        )

        base_url = (cfg.public_base_url or str(request.base_url)).rstrip("/")
        recording_cb = f"{base_url}/api/calls/twilio/recording"
        if city:
            recording_cb = f"{recording_cb}?city={city}"

        twiml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            "<Say voice=\"alice\">"
            "CIRO emergency line connected. Please state the incident and landmark in Urdu or English after the beep."
            "</Say>"
            f'<Record action="{recording_cb}" method="POST" maxLength="120" '
            f'recordingStatusCallback="{recording_cb}" '
            'recordingStatusCallbackMethod="POST" '
            'recordingStatusCallbackEvent="completed" playBeep="true" trim="trim-silence" />'
            "<Say voice=\"alice\">Report recorded. Thank you.</Say>"
            "</Response>"
        )
        return Response(content=twiml, media_type="application/xml")

    @app.post("/api/calls/twilio/status")
    async def twilio_status_webhook(request: Request) -> dict[str, Any]:
        form = await request.form()
        call_id = str(form.get("CallSid") or "")
        call_status = str(form.get("CallStatus") or "")
        if call_id:
            call = db.get_call(call_id)
            if call:
                call.status = call_status or call.status
                db.save_call(call)
        return {"ok": True, "call_id": call_id, "status": call_status}

    @app.post("/api/calls/twilio/recording")
    async def twilio_recording_webhook(
        request: Request,
        city: str | None = Query(default=None),
        sync: bool = Query(default=False),
    ) -> Response:
        content_type = request.headers.get("content-type", "")
        if "application/json" in content_type:
            payload = await request.json()
            call_id = str(payload.get("CallSid") or payload.get("call_id") or f"call-{uuid.uuid4().hex[:10]}")
            recording_url = str(payload.get("RecordingUrl") or payload.get("recording_url") or "")
            recording_status = str(payload.get("RecordingStatus") or "completed").lower()
            caller = str(payload.get("From") or payload.get("caller_number") or "unknown")
            called = str(payload.get("To") or cfg.twilio_phone_number)
            duration_raw = payload.get("RecordingDuration") or payload.get("duration_seconds")
            language_hint = payload.get("language_hint")
        else:
            form = await request.form()
            call_id = str(form.get("CallSid") or f"call-{uuid.uuid4().hex[:10]}")
            recording_url = str(form.get("RecordingUrl") or "")
            recording_status = str(form.get("RecordingStatus") or "completed").lower()
            caller = str(form.get("From") or "unknown")
            called = str(form.get("To") or cfg.twilio_phone_number)
            duration_raw = form.get("RecordingDuration")
            language_hint = None

        if recording_status and recording_status not in {"completed", ""}:
            return Response(content='{"ok": true, "ignored": true}', media_type="application/json")

        if not recording_url:
            raise HTTPException(status_code=400, detail="Missing RecordingUrl")

        duration = float(duration_raw) if duration_raw is not None and str(duration_raw).strip() else None
        incident = await orchestrator.handle_recording_url_ready(
            call_id=call_id,
            recording_url=recording_url,
            caller_number=caller,
            called_number=called,
            city=city,
            duration_seconds=duration,
            provider="twilio",
            language_hint=language_hint,
            run_async=not sync,
        )
        return Response(
            content=incident.model_dump_json(),
            media_type="application/json",
            status_code=200,
        )

    @app.post("/api/calls/ingest-audio")
    async def ingest_audio(
        file: UploadFile = File(...),
        caller_number: str = Form(default="+92-300-0000000"),
        city: str | None = Form(default=None),
        provider: str = Form(default="sip_audio_webhook"),
        duration_seconds: float | None = Form(default=None),
        language_hint: str | None = Form(default=None),
        sync: bool = Query(default=False),
    ) -> dict[str, Any]:
        audio_bytes = await file.read()
        if not audio_bytes:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty")
        ext = Path(file.filename or "recording.wav").suffix.lower()
        if not ext:
            ext = CONTENT_TYPE_TO_EXT.get((file.content_type or "").split(";")[0].strip().lower(), ".wav")

        incident = await orchestrator.handle_audio_upload(
            audio_bytes=audio_bytes,
            ext=ext,
            caller_number=caller_number,
            city=city,
            provider=provider,
            duration_seconds=duration_seconds,
            language_hint=language_hint,
            run_async=not sync,
        )
        return incident.model_dump(mode="json")

    @app.get("/api/calls")
    async def list_calls(limit: int = Query(default=30, ge=1, le=200)) -> list[dict[str, Any]]:
        return [c.model_dump(mode="json") for c in db.list_calls(limit=limit)]

    @app.get("/api/calls/{call_id}")
    async def get_call(call_id: str) -> dict[str, Any]:
        call = db.get_call(call_id)
        if not call:
            raise HTTPException(status_code=404, detail="Call not found")
        return call.model_dump(mode="json")

    @app.get("/api/calls/{call_id}/audio")
    async def get_call_audio(call_id: str) -> FileResponse:
        path = storage.get_recording_path(call_id)
        if not path:
            raise HTTPException(status_code=404, detail="Recording audio not found")
        return FileResponse(path=path, media_type=storage.media_type_for(path), filename=path.name)

    # ─── Standalone Whisper & Verification Endpoints ──────────────────────────
    @app.post("/api/whisper/transcribe")
    async def whisper_transcribe_endpoint(
        file: UploadFile = File(...),
        language: str | None = Form(default=None),
    ) -> dict[str, Any]:
        audio_bytes = await file.read()
        if not audio_bytes:
            raise HTTPException(status_code=400, detail="Empty audio payload")
        ext = Path(file.filename or "sample.wav").suffix.lower() or ".wav"
        temp_id = f"whisper-{uuid.uuid4().hex[:10]}"
        path, _ = storage.save_bytes(temp_id, audio_bytes, ext=ext)
        try:
            res = await whisper.transcribe(path, language_hint=language)
            return {
                "text": res.text,
                "language": res.language,
                "provider": res.provider,
                "segments": res.segments,
            }
        except WhisperUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        finally:
            path.unlink(missing_ok=True)

    @app.post("/api/verification/verify")
    async def verification_endpoint(req: VerificationRequest) -> dict[str, Any]:
        result = await verifier.local_agent.verify(req)
        return result.model_dump(mode="json")

    # ─── Cameras (T-35) ───────────────────────────────────────────────────────
    camera_feedback: list[dict[str, Any]] = []
    app.state.camera_feedback = camera_feedback

    @app.post("/api/cameras/check")
    async def cameras_check(req: CameraCheckRequest) -> dict[str, Any]:
        """Runs the licensed cameras that can see the incident. One dead camera never blocks the others (FR-CAM-003)."""
        cams = camera_catalog.select_cameras(req.lat, req.lon, camera_catalog.load())
        out: list[dict[str, Any]] = []
        watcher = watch_holder["loop"]
        if watcher:
            watcher.verify_started()                       # FR-CAM-010
        try:
            for cam in cams:
                entry: dict[str, Any] = {"camera_id": cam["id"], "label": cam["label"], "licence": cam["licence"],
                                         "demo": cam.get("kind") == "virtual", "analysis": None, "error": None}
                try:
                    res = await camera_verifier.analyze(req.incident_id, req.lat, req.lon, city=req.city, scenario_hint=req.scenario_hint)
                    entry["analysis"] = res.get("analysis", res)
                except CameraVerificationUnavailableError as exc:
                    entry["error"] = str(exc)
                out.append(entry)
        finally:
            if watcher:
                watcher.verify_finished()
        if not camera_verifier.enabled or not out:
            vision = await _gemini_camera_entry(req)
            if vision:
                return {"incident_id": req.incident_id, "cameras": [vision], "enabled": True}
        return {"incident_id": req.incident_id, "cameras": out, "enabled": camera_verifier.enabled}

    async def _gemini_camera_entry(req: CameraCheckRequest) -> dict[str, Any] | None:
        """When the YOLO verifier is off, Gemini vision looks at the nearest real camera still instead."""
        from .services import camera_vision
        res = await camera_vision.look(req.lat, req.lon, req.scenario_hint)
        if not res.get("camera"):
            return None
        frame = camera_vision.FRAMES / f"{res['camera']}.jpg"
        hazards = [h for h in res.get("hazards", []) if h and h != "none"]
        if "sees" not in res:
            return {"camera_id": res["camera"], "label": res.get("camera_name", res["camera"]), "licence": "CC BY 4.0",
                    "demo": True, "analysis": None, "error": res.get("note") or "vision unavailable"}
        where = "covers the scene" if res.get("covers_scene") else f"nearest camera, {res.get('distance_m')} m away"
        notes = res.get("note") or ""
        if res.get("sees"):
            notes = f"{notes} Sees {', '.join(res['sees'])}.".strip()
        analysis = {
            "flagged_type": hazards[0] if hazards else "none",
            "verdict": hazards[0] if hazards else "none",
            "chip": ("GEMINI VISION, " + ", ".join(hazards).upper()) if hazards else "GEMINI VISION, NO HAZARD SEEN",
            "notes": notes, "matches_report": res.get("matches_report"), "traffic": res.get("traffic"),
            "method_summary": f"{res.get('vision_model') or 'Gemini'} read one real Karachi camera still ({where}). Demo pairing of still to camera.",
            "annotated_image_b64": base64.b64encode(frame.read_bytes()).decode() if frame.exists() else None,
            "image_mime": "image/jpeg",
        }
        return {"camera_id": res["camera"], "label": res.get("camera_name", res["camera"]), "licence": "CC BY 4.0",
                "demo": True, "analysis": analysis, "error": None}

    @app.post("/api/cameras/feedback")
    async def cameras_feedback(fb: CameraFeedback) -> dict[str, Any]:
        """Operator answer for evaluation data (spec 6.4, AT-06). Kept in memory for the shift."""
        row = {**fb.model_dump(), "at": datetime.now(timezone.utc).isoformat()}
        camera_feedback.append(row)
        return {"stored": True, "count": len(camera_feedback)}

    # ─── Incidents & Trace REST APIs ──────────────────────────────────────────
    @app.get("/api/incidents")
    async def list_incidents(limit: int = Query(default=30, ge=1, le=200)) -> list[dict[str, Any]]:
        return [inc.model_dump(mode="json") for inc in db.list_incidents(limit=limit)]

    @app.get("/api/incidents/{incident_id}")
    async def get_incident(incident_id: str) -> dict[str, Any]:
        incident = db.get_incident(incident_id)
        if not incident:
            raise HTTPException(status_code=404, detail="Incident not found")
        return incident.model_dump(mode="json")

    @app.get("/api/incidents/{incident_id}/trace")
    async def get_incident_trace(incident_id: str) -> list[dict[str, Any]]:
        incident = db.get_incident(incident_id)
        if not incident:
            raise HTTPException(status_code=404, detail="Incident not found")
        return [ev.model_dump(mode="json") for ev in db.get_trace_events(incident_id)]

    @app.post("/api/incidents/{incident_id}/approve", dependencies=[Depends(require_token)])
    async def approve_incident_dispatch(incident_id: str, _body: DispatchRequest) -> dict[str, Any]:
        incident = db.get_incident(incident_id)
        if not incident:
            raise HTTPException(status_code=404, detail="Incident not found")
        if incident.status != "awaiting_approval":
            raise HTTPException(status_code=409, detail=f"Incident is in status '{incident.status}', not awaiting_approval")
        updated = await orchestrator.dispatch_for_incident(incident_id)
        return updated.model_dump(mode="json")

    @app.post("/api/incidents/{incident_id}/reject", dependencies=[Depends(require_token)])
    async def reject_incident_dispatch(incident_id: str, body: RejectRequest) -> dict[str, Any]:
        incident = db.get_incident(incident_id)
        if not incident:
            raise HTTPException(status_code=404, detail="Incident not found")
        updated = await orchestrator.reject_incident(incident_id, body.reason)
        return updated.model_dump(mode="json")

    # ─── Resources REST APIs ──────────────────────────────────────────────────
    @app.get("/api/resources")
    async def list_resources(
        city: str | None = Query(default=None),
        available_only: bool = Query(default=False),
    ) -> list[dict[str, Any]]:
        return [
            r.model_dump(mode="json")
            for r in db.list_resources(city=city, only_available=available_only)
        ]

    @app.post("/api/resources/{resource_id}/release", dependencies=[Depends(require_token)])
    async def release_resource(resource_id: str) -> dict[str, Any]:
        released = await db.release_resource(resource_id)
        if not released:
            raise HTTPException(status_code=404, detail="Resource not found")
        await ws_manager.broadcast(
            PipelineWsEvent(
                type="resource_update",
                summary=f"{released.label} returned to available pool.",
                key_output=released.status,
                resource=released,
            )
        )
        return released.model_dump(mode="json")

    @app.post("/api/resources/reset", dependencies=[Depends(require_token)])
    async def reset_resources() -> dict[str, Any]:
        count = db.reseed_resources()
        return {"ok": True, "reseeded": count}

    # ─── Live Pipeline WebSocket ──────────────────────────────────────────────
    @app.websocket("/ws/pipeline")
    async def pipeline_websocket(websocket: WebSocket) -> None:
        await ws_manager.connect(websocket)
        try:
            snapshot = PipelineWsEvent(
                type="snapshot",
                summary="Connected to CIRO live pipeline orchestrator",
                data={
                    "incidents": [inc.model_dump(mode="json") for inc in db.list_incidents(limit=20)],
                    "resources": [res.model_dump(mode="json") for res in db.list_resources()],
                    "requireHumanApproval": orchestrator.require_human_approval,
                    "phoneNumber": cfg.twilio_phone_number,
                },
            )
            await websocket.send_text(snapshot.model_dump_json())

            while True:
                msg = await websocket.receive_text()
                if msg.strip().lower() == "ping":
                    await websocket.send_text(
                        PipelineWsEvent(type="pong", summary="pong").model_dump_json()
                    )
        except WebSocketDisconnect:
            await ws_manager.disconnect(websocket)
        except Exception:
            await ws_manager.disconnect(websocket)

    # ─── Ops console event stream (T-06) ─────────────────────────────────────
    @app.websocket("/ws/ops")
    async def ops_websocket(websocket: WebSocket, shift: str = "live", since: int = -1) -> None:
        await ops_bus.attach(shift, websocket, since)
        try:
            while True:
                await websocket.receive_text()
        except Exception:
            ops_bus.detach(shift, websocket)

    @app.get("/api/shifts/{shift_id}/events")
    async def shift_events(shift_id: str, since: int = -1) -> dict[str, Any]:
        events = ops_bus.since(shift_id, since)
        return {"shift": shift_id, "events": events, "last_seq": events[-1]["seq"] if events else since}

    return app


app = create_app()
