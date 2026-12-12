// Client and pure helpers for the Camera tab (T-35, spec 7.7).
import { apiUrl } from '../api/client';

function headers(): Record<string, string> {
  const token = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim();
  return token ? { 'Content-Type': 'application/json', 'X-API-Token': token } : { 'Content-Type': 'application/json' };
}

export interface CameraAnalysis {
  flagged_type?: string;
  confidence?: number;
  people_count?: number;
  notes?: string;
  annotated_image_b64?: string;
  method_summary?: string;
  verdict?: string;
  chip?: string;
  image_mime?: string;
  matches_report?: string;
  traffic?: string;
}

export interface CameraResult {
  camera_id: string;
  label: string;
  licence: string;
  demo: boolean;
  analysis: CameraAnalysis | null;
  error: string | null;
}

export interface CameraCheckResponse { incident_id: string; cameras: CameraResult[]; enabled: boolean }

export type ChipTone = 'hazard' | 'clear' | 'error' | 'off';

/** Verdict chip text and tone. A single frame says "1 frame", a burst verdict carries its own chip. */
export function verdictChip(r: CameraResult): { text: string; tone: ChipTone } {
  if (r.error) return { text: 'CAMERA UNAVAILABLE', tone: 'error' };
  const a = r.analysis;
  if (!a) return { text: 'NOT CHECKED', tone: 'off' };
  if (a.chip) return { text: a.chip, tone: (a.verdict ?? a.flagged_type ?? 'none') === 'none' ? 'clear' : 'hazard' };
  const label = a.flagged_type ?? 'none';
  if (label === 'none') return { text: 'NO HAZARD SEEN (1 frame)', tone: 'clear' };
  return { text: `${label.toUpperCase().replace('_', ' ')} 1 frame, ${(a.confidence ?? 0).toFixed(2)}`, tone: 'hazard' };
}

export function imageSrc(a: CameraAnalysis | null): string | null {
  return a?.annotated_image_b64 ? `data:${a.image_mime ?? 'image/png'};base64,${a.annotated_image_b64}` : null;
}

export async function checkCameras(body: { incident_id: string; lat: number; lon: number; city?: string; scenario_hint?: string }, signal?: AbortSignal): Promise<CameraCheckResponse> {
  const res = await fetch(apiUrl('/api/cameras/check'), { method: 'POST', headers: headers(), body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error(`Camera check failed (${res.status})`);
  return (await res.json()) as CameraCheckResponse;
}

export async function sendFeedback(incident_id: string, camera_id: string, matches: boolean): Promise<void> {
  const res = await fetch(apiUrl('/api/cameras/feedback'), { method: 'POST', headers: headers(), body: JSON.stringify({ incident_id, camera_id, matches }) });
  if (!res.ok) throw new Error(`Feedback failed (${res.status})`);
}
