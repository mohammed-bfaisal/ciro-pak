from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


StageName = Literal[
    "call_connected",
    "recording_started",
    "recording_saved",
    "transcription_started",
    "transcription_completed",
    "verification_started",
    "verification_completed",
    "camera_verification_started",
    "camera_verification_completed",
    "resource_selected",
    "dispatch_completed",
]

StageStatus = Literal["pending", "started", "completed", "failed", "skipped"]

VerificationDecision = Literal["pass", "fail", "review", "error", "pending"]

PIPELINE_STAGE_ORDER: list[StageName] = [
    "call_connected",
    "recording_started",
    "recording_saved",
    "transcription_started",
    "transcription_completed",
    "verification_started",
    "verification_completed",
    "camera_verification_started",
    "camera_verification_completed",
    "resource_selected",
    "dispatch_completed",
]


class GeoPoint(BaseModel):
    lat: float
    lng: float
    label: str


class TranscriptSegment(BaseModel):
    start: float = 0.0
    end: float = 0.0
    text: str


class ExtractedIncidentInfo(BaseModel):
    crisis_type: str = "unknown"
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    title: str = "Reported Emergency Incident"
    location_text: str = ""
    city: str = "karachi"
    lat: float | None = None
    lng: float | None = None
    required_resource_type: str = "rescue_team"
    affected_population: int = 250


class VerificationRequest(BaseModel):
    incident_id: str
    call_id: str
    transcript: str
    language: str = "ur-en"
    caller_number: str = "unknown"
    city: str = "karachi"
    call_duration_seconds: float | None = None
    received_at: str = Field(default_factory=utc_now_iso)
    metadata: dict[str, Any] = Field(default_factory=dict)


class VerificationResponse(BaseModel):
    confidence_score: float = Field(ge=0.0, le=1.0)
    decision: VerificationDecision
    passed: bool
    threshold: float = 0.65
    reasoning: str
    flags: list[str] = Field(default_factory=list)
    factors: dict[str, float] = Field(default_factory=dict)
    extracted_incident: ExtractedIncidentInfo | None = None
    agent_source: str = "zaryab-compatible-local"


class TraceEvent(BaseModel):
    id: str
    incident_id: str
    call_id: str | None = None
    stage: str
    status: StageStatus
    timestamp: str = Field(default_factory=utc_now_iso)
    title: str
    summary: str
    key_output: str = ""
    data: dict[str, Any] = Field(default_factory=dict)


class ResourceRecord(BaseModel):
    id: str
    city: str
    type: str
    label: str
    status: Literal["available", "dispatched", "en_route", "on_scene", "returning"] = "available"
    location: GeoPoint
    current_position: GeoPoint
    target_position: GeoPoint | None = None
    assigned_incident_id: str | None = None
    capacity: int = 4
    current_load: int = 0
    eta_seconds: int | None = None
    eta_minutes: int | None = None
    distance_km: float | None = None
    route_coordinates: list[list[float]] | None = None
    route_provider: str | None = None
    route_fallback_reason: str | None = None
    source: str | None = None
    updated_at: str = Field(default_factory=utc_now_iso)


class CallRecord(BaseModel):
    call_id: str
    incident_id: str
    provider: str = "twilio"
    caller_number: str = "unknown"
    called_number: str = ""
    city: str = "karachi"
    status: str = "ringing"
    started_at: str = Field(default_factory=utc_now_iso)
    ended_at: str | None = None
    duration_seconds: float | None = None
    recording_url: str | None = None
    local_audio_path: str | None = None
    audio_url: str | None = None
    transcript: str | None = None
    language: str | None = None
    whisper_provider: str | None = None
    transcript_segments: list[TranscriptSegment] = Field(default_factory=list)


class IncidentRecord(BaseModel):
    incident_id: str
    call_id: str
    city: str = "karachi"
    title: str = "Incoming Emergency Call"
    crisis_type: str = "unknown"
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    status: Literal[
        "incoming_call",
        "recording",
        "transcribing",
        "verifying",
        "pending_verification",
        "awaiting_approval",
        "flagged_rejected",
        "responding",
        "resolved",
        "failed",
    ] = "incoming_call"
    caller_number: str = "unknown"
    location: GeoPoint
    affected_radius_km: float = 1.2
    affected_population: int = 250
    audio_url: str | None = None
    transcript: str | None = None
    language: str | None = None
    verification_status: VerificationDecision = "pending"
    verification_score: float | None = None
    verification_reasoning: str | None = None
    verification_flags: list[str] = Field(default_factory=list)
    verification_factors: dict[str, float] = Field(default_factory=dict)
    camera_checked: bool = False
    camera_id: str | None = None
    camera_label: str | None = None
    camera_distance_km: float | None = None
    camera_flagged_type: str | None = None
    camera_confidence: float | None = None
    camera_people_count: int | None = None
    camera_notes: str | None = None
    camera_annotated_image_b64: str | None = None
    selected_resource_id: str | None = None
    selected_resource_label: str | None = None
    selected_resource_type: str | None = None
    route_coordinates: list[list[float]] | None = None
    route_provider: str | None = None
    eta_seconds: int | None = None
    eta_minutes: int | None = None
    distance_km: float | None = None
    requires_approval: bool = False
    current_stage: str = "call_connected"
    stage_statuses: dict[str, StageStatus] = Field(
        default_factory=lambda: {stage: "pending" for stage in PIPELINE_STAGE_ORDER}
    )
    trace: list[TraceEvent] = Field(default_factory=list)
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)


class PipelineWsEvent(BaseModel):
    type: Literal["snapshot", "stage_event", "resource_update", "incident_update", "pong"]
    incident_id: str | None = None
    stage: str | None = None
    status: StageStatus | None = None
    timestamp: str = Field(default_factory=utc_now_iso)
    summary: str = ""
    key_output: str = ""
    data: dict[str, Any] = Field(default_factory=dict)
    incident: IncidentRecord | None = None
    resource: ResourceRecord | None = None
    trace_event: TraceEvent | None = None


class DispatchRequest(BaseModel):
    approved_by: str = "dispatcher"


class RejectRequest(BaseModel):
    reason: str = "Rejected by dispatcher"
