from __future__ import annotations

import asyncio
import uuid
from pathlib import Path
from typing import Any

from ..database import CITY_CENTERS, OrchestratorDatabase
from ..models import (
    CallRecord,
    GeoPoint,
    IncidentRecord,
    PipelineWsEvent,
    ResourceRecord,
    StageStatus,
    TraceEvent,
    VerificationRequest,
    utc_now_iso,
)
from ..ws_manager import WebSocketManager
from .camera_verification_client import CameraVerificationClient, CameraVerificationUnavailableError
from .resource_dispatcher import NoAvailableResourceError, ResourceDispatcher
from .storage import RecordingStorage
from .verification_agent import VerificationAgentError, VerificationClient
from .whisper_worker import WhisperUnavailableError, WhisperWorker

# Crisis types verified by Zaryab's call-transcript agent that have a matching
# camera-verification demo scenario (see camera-verification/sample_frames.py).
# Types with no honest match are left unmapped on purpose, the stage is
# skipped rather than guessing a scenario_hint for them.
CRISIS_TYPE_TO_CAMERA_SCENARIO: dict[str, str] = {
    "flood": "flood",
    "protest": "crowd_disturbance",
    "accident": "violent_incident",
    "heatwave": "violent_incident",
}


def _camera_scenario_for(crisis_type: str, preferred_resource_type: str | None) -> str | None:
    """Varisha's LocalVerificationAgent remaps raw hazard type 'fire' to frontend
    crisis_type 'infrastructure' (to fit the existing CrisisType enum), while
    keeping required_resource_type='fire_truck' to tell the two apart. So a
    true fire is detected by resource type, not crisis_type alone; a real
    structural collapse (also 'infrastructure', but resource_type='rescue_team')
    has no matching camera demo scenario and is correctly left unmapped."""
    if preferred_resource_type == "fire_truck":
        return "fire"
    return CRISIS_TYPE_TO_CAMERA_SCENARIO.get(crisis_type)


class PipelineOrchestrator:
    """Asyncio orchestrator driving Call -> Recording -> Whisper -> Verification -> Dispatch."""

    def __init__(
        self,
        db: OrchestratorDatabase,
        ws_manager: WebSocketManager,
        storage: RecordingStorage,
        whisper: WhisperWorker,
        verifier: VerificationClient,
        dispatcher: ResourceDispatcher,
        default_city: str = "karachi",
        twilio_account_sid: str | None = None,
        twilio_auth_token: str | None = None,
        require_human_approval: bool = False,
        camera_verifier: CameraVerificationClient | None = None,
    ) -> None:
        self.db = db
        self.ws_manager = ws_manager
        self.storage = storage
        self.whisper = whisper
        self.verifier = verifier
        self.dispatcher = dispatcher
        self.camera_verifier = camera_verifier or CameraVerificationClient(agent_url=None)
        self.default_city = default_city
        self.twilio_account_sid = twilio_account_sid
        self.twilio_auth_token = twilio_auth_token
        self.require_human_approval = require_human_approval
        self._background_tasks: set[asyncio.Task[Any]] = set()
        self._preferred_resource_by_incident: dict[str, str] = {}

    async def _emit_stage(
        self,
        incident: IncidentRecord,
        stage: str,
        status: StageStatus,
        title: str,
        summary: str,
        key_output: str = "",
        data: dict[str, Any] | None = None,
        resource: ResourceRecord | None = None,
    ) -> TraceEvent:
        incident.current_stage = stage
        incident.stage_statuses[stage] = status
        event = TraceEvent(
            id=f"tr-{uuid.uuid4().hex[:10]}",
            incident_id=incident.incident_id,
            call_id=incident.call_id,
            stage=stage,
            status=status,
            timestamp=utc_now_iso(),
            title=title,
            summary=summary,
            key_output=key_output,
            data=data or {},
        )
        incident.trace.append(event)
        self.db.add_trace_event(event)
        self.db.save_incident(incident)

        await self.ws_manager.broadcast(
            PipelineWsEvent(
                type="stage_event",
                incident_id=incident.incident_id,
                stage=stage,
                status=status,
                timestamp=event.timestamp,
                summary=summary,
                key_output=key_output,
                data=data or {},
                incident=incident,
                resource=resource,
                trace_event=event,
            )
        )
        return event

    def _create_initial_incident(
        self,
        call_id: str,
        caller_number: str,
        called_number: str,
        city: str,
        provider: str,
    ) -> tuple[IncidentRecord, CallRecord]:
        safe_city = city if city in CITY_CENTERS else self.default_city
        lat, lng, city_label = CITY_CENTERS[safe_city]
        incident_id = f"inc-{uuid.uuid4().hex[:8]}"

        incident = IncidentRecord(
            incident_id=incident_id,
            call_id=call_id,
            city=safe_city,
            title=f"Incoming Emergency Call ({caller_number})",
            status="incoming_call",
            caller_number=caller_number,
            location=GeoPoint(lat=lat, lng=lng, label=f"{city_label} Call Intake"),
            requires_approval=self.require_human_approval,
        )
        call = CallRecord(
            call_id=call_id,
            incident_id=incident_id,
            provider=provider,
            caller_number=caller_number,
            called_number=called_number,
            city=safe_city,
            status="in_progress",
        )
        self.db.save_call(call)
        self.db.save_incident(incident)
        return incident, call

    async def handle_call_connected(
        self,
        call_id: str,
        caller_number: str = "unknown",
        called_number: str = "",
        city: str | None = None,
        provider: str = "twilio",
    ) -> IncidentRecord:
        existing = self.db.get_incident_by_call_id(call_id)
        if existing:
            return existing

        incident, _ = self._create_initial_incident(
            call_id=call_id,
            caller_number=caller_number,
            called_number=called_number,
            city=city or self.default_city,
            provider=provider,
        )
        await self._emit_stage(
            incident=incident,
            stage="call_connected",
            status="completed",
            title="Call Connected",
            summary=f"Incoming {provider} call from {caller_number} detected automatically.",
            key_output=f"Caller {caller_number} ({incident.city})",
            data={"call_id": call_id, "caller_number": caller_number, "provider": provider},
        )
        incident.status = "recording"
        await self._emit_stage(
            incident=incident,
            stage="recording_started",
            status="started",
            title="Recording Started",
            summary="Call audio recording started automatically.",
            key_output="Recording active...",
            data={"call_id": call_id},
        )
        return incident

    async def handle_recording_url_ready(
        self,
        call_id: str,
        recording_url: str,
        caller_number: str = "unknown",
        called_number: str = "",
        city: str | None = None,
        duration_seconds: float | None = None,
        provider: str = "twilio",
        language_hint: str | None = None,
        run_async: bool = True,
    ) -> IncidentRecord:
        incident = self.db.get_incident_by_call_id(call_id)
        if not incident:
            incident = await self.handle_call_connected(
                call_id=call_id,
                caller_number=caller_number,
                called_number=called_number,
                city=city,
                provider=provider,
            )

        call = self.db.get_call(call_id)
        assert call is not None
        call.recording_url = recording_url
        call.duration_seconds = duration_seconds
        call.ended_at = utc_now_iso()
        call.status = "completed"

        try:
            audio_path, audio_url = await self.storage.download_recording(
                call_id=call_id,
                recording_url=recording_url,
                twilio_account_sid=self.twilio_account_sid,
                twilio_auth_token=self.twilio_auth_token,
            )
        except Exception as exc:
            incident.status = "failed"
            self.db.save_call(call)
            await self._emit_stage(
                incident=incident,
                stage="recording_saved",
                status="failed",
                title="Recording Download Failed",
                summary=f"Failed to save recording from {recording_url}: {exc}",
                key_output=str(exc),
            )
            return incident

        return await self._finalize_recording_and_launch(
            incident=incident,
            call=call,
            audio_path=audio_path,
            audio_url=audio_url,
            duration_seconds=duration_seconds,
            language_hint=language_hint,
            run_async=run_async,
        )

    async def handle_audio_upload(
        self,
        audio_bytes: bytes,
        ext: str = ".wav",
        call_id: str | None = None,
        caller_number: str = "+92-300-0000000",
        city: str | None = None,
        provider: str = "sip_audio_webhook",
        duration_seconds: float | None = None,
        language_hint: str | None = None,
        run_async: bool = True,
    ) -> IncidentRecord:
        resolved_call_id = call_id or f"call-{uuid.uuid4().hex[:10]}"
        incident = await self.handle_call_connected(
            call_id=resolved_call_id,
            caller_number=caller_number,
            city=city,
            provider=provider,
        )
        call = self.db.get_call(resolved_call_id)
        assert call is not None
        call.ended_at = utc_now_iso()
        call.duration_seconds = duration_seconds
        call.status = "completed"

        audio_path, audio_url = self.storage.save_bytes(resolved_call_id, audio_bytes, ext=ext)
        return await self._finalize_recording_and_launch(
            incident=incident,
            call=call,
            audio_path=audio_path,
            audio_url=audio_url,
            duration_seconds=duration_seconds,
            language_hint=language_hint,
            run_async=run_async,
        )

    async def _finalize_recording_and_launch(
        self,
        incident: IncidentRecord,
        call: CallRecord,
        audio_path: Path,
        audio_url: str,
        duration_seconds: float | None,
        language_hint: str | None,
        run_async: bool,
    ) -> IncidentRecord:
        call.local_audio_path = str(audio_path)
        call.audio_url = audio_url
        self.db.save_call(call)

        incident.audio_url = audio_url
        incident.stage_statuses["recording_started"] = "completed"
        await self._emit_stage(
            incident=incident,
            stage="recording_saved",
            status="completed",
            title="Recording Saved",
            summary=f"Call audio saved to {audio_path.name} ({audio_path.stat().st_size} bytes).",
            key_output=audio_url,
            data={
                "audio_url": audio_url,
                "file_size_bytes": audio_path.stat().st_size,
                "duration_seconds": duration_seconds,
            },
        )

        if run_async:
            task = asyncio.create_task(
                self.run_post_recording_pipeline(incident.incident_id, language_hint=language_hint)
            )
            self._background_tasks.add(task)
            task.add_done_callback(self._background_tasks.discard)
        else:
            await self.run_post_recording_pipeline(incident.incident_id, language_hint=language_hint)

        return self.db.get_incident(incident.incident_id) or incident

    async def run_post_recording_pipeline(
        self,
        incident_id: str,
        language_hint: str | None = None,
    ) -> IncidentRecord:
        incident = self.db.get_incident(incident_id)
        if not incident:
            raise KeyError(f"Incident not found: {incident_id}")
        call = self.db.get_call(incident.call_id)
        if not call or not call.local_audio_path:
            raise RuntimeError(f"Missing audio recording for incident {incident_id}")

        # Stage 3: Automatic Whisper Transcription
        incident.status = "transcribing"
        await self._emit_stage(
            incident=incident,
            stage="transcription_started",
            status="started",
            title="Whisper Transcription Started",
            summary="Streaming call recording to Whisper worker (Urdu + English).",
            key_output="Processing audio...",
        )

        try:
            transcript_res = await self.whisper.transcribe(
                Path(call.local_audio_path),
                language_hint=language_hint,
            )
        except WhisperUnavailableError as exc:
            incident.status = "failed"
            await self._emit_stage(
                incident=incident,
                stage="transcription_completed",
                status="failed",
                title="Transcription Failed",
                summary=str(exc),
                key_output="Whisper unavailable",
            )
            return incident
        except Exception as exc:
            incident.status = "failed"
            await self._emit_stage(
                incident=incident,
                stage="transcription_completed",
                status="failed",
                title="Transcription Error",
                summary=f"Whisper worker error: {exc}",
                key_output="Error",
            )
            return incident

        call.transcript = transcript_res.text
        call.language = transcript_res.language
        call.whisper_provider = transcript_res.provider
        self.db.save_call(call)

        incident.transcript = transcript_res.text
        incident.language = transcript_res.language
        await self._emit_stage(
            incident=incident,
            stage="transcription_completed",
            status="completed",
            title="Transcript Ready",
            summary=f"Transcribed via {transcript_res.provider} (detected: {transcript_res.language}).",
            key_output=transcript_res.text[:140],
            data={
                "transcript": transcript_res.text,
                "language": transcript_res.language,
                "provider": transcript_res.provider,
                "segments": transcript_res.segments,
            },
        )

        # Stage 4: Zaryab Verification Agent
        incident.status = "verifying"
        await self._emit_stage(
            incident=incident,
            stage="verification_started",
            status="started",
            title="Verification Agent Running",
            summary="Evaluating credibility, location consistency, and contradictions.",
            key_output="Scoring credibility...",
        )

        verify_req = VerificationRequest(
            incident_id=incident.incident_id,
            call_id=incident.call_id,
            transcript=transcript_res.text,
            language=transcript_res.language,
            caller_number=incident.caller_number,
            city=incident.city,
            call_duration_seconds=call.duration_seconds,
            metadata={"whisper_provider": transcript_res.provider},
        )

        try:
            verify_res = await self.verifier.verify(verify_req)
        except VerificationAgentError as exc:
            incident.status = "pending_verification"
            incident.verification_status = "error"
            incident.verification_reasoning = str(exc)
            await self._emit_stage(
                incident=incident,
                stage="verification_completed",
                status="failed",
                title="Verification Agent Unavailable",
                summary=str(exc),
                key_output="Pending verification (no dispatch)",
                data={"error": str(exc)},
            )
            return incident

        incident.verification_score = verify_res.confidence_score
        incident.verification_status = verify_res.decision
        incident.verification_reasoning = verify_res.reasoning
        incident.verification_flags = verify_res.flags
        incident.verification_factors = verify_res.factors

        if verify_res.extracted_incident:
            ext = verify_res.extracted_incident
            incident.title = ext.title
            incident.crisis_type = ext.crisis_type
            incident.severity = ext.severity
            incident.affected_population = ext.affected_population
            if ext.city in CITY_CENTERS:
                incident.city = ext.city
            if ext.lat is not None and ext.lng is not None:
                incident.location = GeoPoint(
                    lat=ext.lat,
                    lng=ext.lng,
                    label=ext.location_text or incident.location.label,
                )
            self._preferred_resource_by_incident[incident.incident_id] = ext.required_resource_type

        if not verify_res.passed:
            incident.status = "flagged_rejected"
            await self._emit_stage(
                incident=incident,
                stage="verification_completed",
                status="completed",
                title=f"Verification {verify_res.decision.upper()} ({int(round(verify_res.confidence_score * 100))}%)",
                summary=verify_res.reasoning,
                key_output=f"{verify_res.decision.upper()} ({verify_res.confidence_score:.2f}) - Dispatch blocked",
                data=verify_res.model_dump(mode="json"),
            )
            await self._emit_stage(
                incident=incident,
                stage="resource_selected",
                status="skipped",
                title="Dispatch Skipped",
                summary="Incident failed verification threshold or triggered contradiction flags.",
                key_output="No unit dispatched",
            )
            await self._emit_stage(
                incident=incident,
                stage="dispatch_completed",
                status="skipped",
                title="Awaiting Review / Closed",
                summary="Rejected/flagged calls are never automatically dispatched.",
                key_output="Hold for review",
            )
            return incident

        await self._emit_stage(
            incident=incident,
            stage="verification_completed",
            status="completed",
            title=f"Verification PASSED ({int(round(verify_res.confidence_score * 100))}%)",
            summary=verify_res.reasoning,
            key_output=f"PASS ({verify_res.confidence_score:.2f}) -> {incident.location.label}",
            data=verify_res.model_dump(mode="json"),
        )

        await self._run_camera_verification(incident)

        if incident.requires_approval:
            incident.status = "awaiting_approval"
            self.db.save_incident(incident)
            await self.ws_manager.broadcast(
                PipelineWsEvent(
                    type="incident_update",
                    incident_id=incident.incident_id,
                    stage="verification_completed",
                    status="completed",
                    summary="Verified; awaiting dispatcher approval before unit dispatch.",
                    key_output="Approval required",
                    incident=incident,
                )
            )
            return incident

        return await self.dispatch_for_incident(incident.incident_id)

    async def _run_camera_verification(self, incident: IncidentRecord) -> None:
        """Stage: pull nearest CCTV camera, run computer-vision analysis,
        attach the result to the incident. Purely informational and additive,
        it does not gate dispatch, consistent with the proposal's own caveat
        that camera-only flags (fog/night/smoke misreads) must always reach a
        human, never substitute for the call-transcript verification that
        already passed. If no CAMERA_VERIFICATION_AGENT_URL is configured, the
        stage is skipped, not faked."""
        if not self.camera_verifier.enabled:
            await self._emit_stage(
                incident=incident,
                stage="camera_verification_completed",
                status="skipped",
                title="Camera Verification Skipped",
                summary="No camera verification agent configured (CAMERA_VERIFICATION_AGENT_URL unset).",
                key_output="Skipped",
            )
            return

        preferred_resource_type = self._preferred_resource_by_incident.get(incident.incident_id)
        scenario_hint = _camera_scenario_for(incident.crisis_type, preferred_resource_type)
        await self._emit_stage(
            incident=incident,
            stage="camera_verification_started",
            status="started",
            title="Pulling Nearest CCTV Camera",
            summary=f"Looking up the nearest camera to {incident.location.label}.",
            key_output="Locating camera...",
        )

        if not scenario_hint:
            await self._emit_stage(
                incident=incident,
                stage="camera_verification_completed",
                status="skipped",
                title="Camera Verification Skipped",
                summary=f"No demo camera footage available for crisis type '{incident.crisis_type}'.",
                key_output="Skipped (no matching scenario)",
            )
            return

        try:
            result = await self.camera_verifier.analyze(
                incident_id=incident.incident_id,
                lat=incident.location.lat,
                lng=incident.location.lng,
                city=incident.city,
                scenario_hint=scenario_hint,
            )
        except CameraVerificationUnavailableError as exc:
            await self._emit_stage(
                incident=incident,
                stage="camera_verification_completed",
                status="failed",
                title="Camera Verification Agent Unavailable",
                summary=str(exc),
                key_output="Camera check failed, call-transcript verification still stands",
                data={"error": str(exc)},
            )
            return

        camera = result.get("camera", {})
        analysis = result.get("analysis", {})
        incident.camera_checked = True
        incident.camera_id = camera.get("camera_id")
        incident.camera_label = camera.get("label")
        incident.camera_distance_km = camera.get("distance_km")
        incident.camera_flagged_type = analysis.get("flagged_type")
        incident.camera_confidence = analysis.get("confidence")
        incident.camera_people_count = analysis.get("people_count")
        incident.camera_notes = analysis.get("notes")
        incident.camera_annotated_image_b64 = analysis.get("annotated_image_b64")

        corroborates = analysis.get("flagged_type") == scenario_hint
        if corroborates:
            summary = f"{camera.get('label')} ({camera.get('distance_km')} km away) visually corroborates the {scenario_hint} report: {analysis.get('notes')}"
        else:
            summary = f"{camera.get('label')} ({camera.get('distance_km')} km away) did not visually corroborate the {scenario_hint} report ({analysis.get('notes')}); operator should double-check."
            incident.requires_approval = True  # disagreement is a reason for a human to look, not a silent downgrade

        await self._emit_stage(
            incident=incident,
            stage="camera_verification_completed",
            status="completed",
            title=f"Camera Verification: {analysis.get('flagged_type', 'none').upper()} ({int(round((analysis.get('confidence') or 0) * 100))}%)",
            summary=summary,
            key_output=f"{camera.get('label')}, {analysis.get('people_count', 0)} person(s) detected",
            data={
                "camera": camera,
                "flagged_type": analysis.get("flagged_type"),
                "confidence": analysis.get("confidence"),
                "people_count": analysis.get("people_count"),
                "method_summary": analysis.get("method_summary"),
                "annotated_image_b64": analysis.get("annotated_image_b64"),
            },
        )

    async def dispatch_for_incident(self, incident_id: str) -> IncidentRecord:
        incident = self.db.get_incident(incident_id)
        if not incident:
            raise KeyError(f"Incident not found: {incident_id}")

        preferred = self._preferred_resource_by_incident.get(incident_id)
        try:
            dispatch = await self.dispatcher.select_and_dispatch(
                incident=incident,
                preferred_resource_type=preferred,
            )
        except NoAvailableResourceError as exc:
            incident.status = "failed"
            await self._emit_stage(
                incident=incident,
                stage="resource_selected",
                status="failed",
                title="No Available Unit",
                summary=str(exc),
                key_output="No unit available",
            )
            return incident

        res = dispatch.resource
        incident.selected_resource_id = res.id
        incident.selected_resource_label = res.label
        incident.selected_resource_type = res.type
        incident.distance_km = dispatch.distance_km
        incident.eta_seconds = dispatch.eta_seconds
        incident.eta_minutes = dispatch.eta_minutes
        incident.route_coordinates = dispatch.route_coordinates
        incident.route_provider = dispatch.route_provider

        await self._emit_stage(
            incident=incident,
            stage="resource_selected",
            status="completed",
            title="Nearest Resource Selected",
            summary=(
                f"Selected {res.label} ({res.type}) at {dispatch.distance_km:.2f} km "
                f"from {incident.location.label}."
            ),
            key_output=f"{res.label} ({dispatch.distance_km:.2f} km, ETA {dispatch.eta_minutes}m)",
            data={
                "resource_id": res.id,
                "resource_label": res.label,
                "resource_type": res.type,
                "distance_km": dispatch.distance_km,
                "eta_seconds": dispatch.eta_seconds,
                "eta_minutes": dispatch.eta_minutes,
            },
            resource=res,
        )

        incident.status = "responding"
        await self._emit_stage(
            incident=incident,
            stage="dispatch_completed",
            status="completed",
            title="Unit Dispatched & En Route",
            summary=(
                f"{res.label} status flipped to en_route via {dispatch.route_provider} "
                f"({len(dispatch.route_coordinates)} route points)."
            ),
            key_output=f"en_route -> {incident.location.label} ({dispatch.eta_minutes} min)",
            data={
                "resource_id": res.id,
                "status": res.status,
                "route_provider": dispatch.route_provider,
                "route_points": len(dispatch.route_coordinates),
            },
            resource=res,
        )
        return incident

    async def reject_incident(self, incident_id: str, reason: str) -> IncidentRecord:
        incident = self.db.get_incident(incident_id)
        if not incident:
            raise KeyError(f"Incident not found: {incident_id}")
        incident.status = "flagged_rejected"
        incident.verification_reasoning = f"{incident.verification_reasoning or ''} | Dispatcher: {reason}".strip(" |")
        await self._emit_stage(
            incident=incident,
            stage="dispatch_completed",
            status="skipped",
            title="Dispatch Rejected by Operator",
            summary=reason,
            key_output="Rejected",
        )
        return incident
