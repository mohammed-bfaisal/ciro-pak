import type { City } from '../types';
import { resolveSameOrigin } from './client';

export type PipelineStageStatus = 'pending' | 'started' | 'completed' | 'failed' | 'skipped';

export interface LiveTraceEvent {
  id: string;
  incident_id: string;
  call_id?: string | null;
  stage: string;
  status: PipelineStageStatus;
  timestamp: string;
  title: string;
  summary: string;
  key_output: string;
  data: Record<string, unknown>;
}

export interface LiveGeoPoint {
  lat: number;
  lng: number;
  label: string;
}

export interface LiveIncident {
  incident_id: string;
  call_id: string;
  city: City | string;
  title: string;
  crisis_type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status:
    | 'incoming_call'
    | 'recording'
    | 'transcribing'
    | 'verifying'
    | 'pending_verification'
    | 'awaiting_approval'
    | 'flagged_rejected'
    | 'responding'
    | 'resolved'
    | 'failed';
  caller_number: string;
  location: LiveGeoPoint;
  affected_radius_km: number;
  affected_population: number;
  audio_url?: string | null;
  transcript?: string | null;
  language?: string | null;
  verification_status: 'pass' | 'fail' | 'review' | 'error' | 'pending';
  verification_score?: number | null;
  verification_reasoning?: string | null;
  verification_flags: string[];
  verification_factors: Record<string, number>;
  camera_checked: boolean;
  camera_id?: string | null;
  camera_label?: string | null;
  camera_distance_km?: number | null;
  camera_flagged_type?: string | null;
  camera_confidence?: number | null;
  camera_people_count?: number | null;
  camera_notes?: string | null;
  camera_annotated_image_b64?: string | null;
  selected_resource_id?: string | null;
  selected_resource_label?: string | null;
  selected_resource_type?: string | null;
  route_coordinates?: [number, number][] | null;
  route_provider?: string | null;
  eta_seconds?: number | null;
  eta_minutes?: number | null;
  distance_km?: number | null;
  requires_approval: boolean;
  current_stage: string;
  stage_statuses: Record<string, PipelineStageStatus>;
  trace: LiveTraceEvent[];
  created_at: string;
  updated_at: string;
}

export interface LiveResource {
  id: string;
  city: string;
  type: string;
  label: string;
  status: 'available' | 'dispatched' | 'en_route' | 'on_scene' | 'returning';
  location: LiveGeoPoint;
  current_position: LiveGeoPoint;
  target_position?: LiveGeoPoint | null;
  assigned_incident_id?: string | null;
  capacity: number;
  current_load: number;
  eta_seconds?: number | null;
  eta_minutes?: number | null;
  distance_km?: number | null;
  route_coordinates?: [number, number][] | null;
  route_provider?: string | null;
  updated_at: string;
}

export interface OrchestratorHealth {
  status: string;
  service: string;
  timestamp: string;
  phone: {
    provider: string;
    phoneNumber: string;
    twilioConfigured: boolean;
  };
  whisper: {
    mode: string;
    model: string;
    remoteWorkerUrl: boolean;
    cloudKeyConfigured: boolean;
  };
  verification: {
    mode: string;
    agentUrl: string | null;
    threshold: number;
  };
  dispatch: {
    totalResources: number;
    availableResources: number;
    requireHumanApproval: boolean;
    defaultCity: string;
  };
  websocketClients: number;
}

export interface PipelineWsPayload {
  type: 'snapshot' | 'stage_event' | 'resource_update' | 'incident_update' | 'pong';
  incident_id?: string | null;
  stage?: string | null;
  status?: PipelineStageStatus | null;
  timestamp: string;
  summary: string;
  key_output: string;
  data: Record<string, unknown>;
  incident?: LiveIncident | null;
  resource?: LiveResource | null;
  trace_event?: LiveTraceEvent | null;
}

const DEFAULT_ORCHESTRATOR_URL = 'http://127.0.0.1:8000';

export function getOrchestratorBaseUrl(): string {
  const configured = resolveSameOrigin(import.meta.env.VITE_ORCHESTRATOR_URL as string | undefined);
  const cleaned = configured?.trim();
  // In dev with nothing configured, use the page's own origin. Vite proxies /api and /ws (ADR-005).
  if (!cleaned && import.meta.env.DEV && typeof window !== 'undefined') return window.location.origin;
  return (cleaned || DEFAULT_ORCHESTRATOR_URL).replace(/\/+$/, '');
}

export function getOrchestratorWsUrl(): string {
  const base = getOrchestratorBaseUrl();
  if (base.startsWith('https://')) {
    return `${base.replace('https://', 'wss://')}/ws/pipeline`;
  }
  if (base.startsWith('http://')) {
    return `${base.replace('http://', 'ws://')}/ws/pipeline`;
  }
  return `ws://${base}/ws/pipeline`;
}

export function resolveOrchestratorAssetUrl(relativeOrAbsolute?: string | null): string | null {
  if (!relativeOrAbsolute) return null;
  if (relativeOrAbsolute.startsWith('http://') || relativeOrAbsolute.startsWith('https://')) {
    return relativeOrAbsolute;
  }
  const normalized = relativeOrAbsolute.startsWith('/') ? relativeOrAbsolute : `/${relativeOrAbsolute}`;
  return `${getOrchestratorBaseUrl()}${normalized}`;
}

async function orchFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = `${getOrchestratorBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
  const resp = await fetch(url, init);
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Orchestrator ${resp.status}: ${text || resp.statusText}`);
  }
  return (await resp.json()) as T;
}

export async function fetchOrchestratorHealth(): Promise<OrchestratorHealth | null> {
  try {
    const h = await orchFetch<OrchestratorHealth>('/api/health');
    // A proxy error body is not a health report. Treat anything without the expected sections as offline.
    return h && h.phone && h.whisper ? h : null;
  } catch {
    return null;
  }
}

export async function fetchLiveIncidents(): Promise<LiveIncident[]> {
  return orchFetch<LiveIncident[]>('/api/incidents');
}

export async function fetchLiveIncidentTrace(incidentId: string): Promise<LiveTraceEvent[]> {
  return orchFetch<LiveTraceEvent[]>(`/api/incidents/${encodeURIComponent(incidentId)}/trace`);
}

export async function fetchLiveResources(city?: string): Promise<LiveResource[]> {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  return orchFetch<LiveResource[]>(`/api/resources${qs}`);
}

export async function approveLiveDispatch(incidentId: string): Promise<LiveIncident> {
  return orchFetch<LiveIncident>(`/api/incidents/${encodeURIComponent(incidentId)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approved_by: 'dispatcher' }),
  });
}

export async function rejectLiveDispatch(incidentId: string, reason: string): Promise<LiveIncident> {
  return orchFetch<LiveIncident>(`/api/incidents/${encodeURIComponent(incidentId)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
}

export async function releaseLiveResource(resourceId: string): Promise<LiveResource> {
  return orchFetch<LiveResource>(`/api/resources/${encodeURIComponent(resourceId)}/release`, {
    method: 'POST',
  });
}

export async function ingestCallAudio(
  file: Blob,
  options: {
    filename?: string;
    callerNumber?: string;
    city?: string;
    durationSeconds?: number;
    languageHint?: string;
  } = {},
): Promise<LiveIncident> {
  const form = new FormData();
  form.append('file', file, options.filename ?? 'call_recording.wav');
  form.append('caller_number', options.callerNumber ?? '+92-300-5550199');
  if (options.city) form.append('city', options.city);
  if (options.durationSeconds !== undefined) {
    form.append('duration_seconds', String(options.durationSeconds));
  }
  if (options.languageHint) form.append('language_hint', options.languageHint);

  return orchFetch<LiveIncident>('/api/calls/ingest-audio', {
    method: 'POST',
    body: form,
  });
}
