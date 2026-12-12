// Spoken emergency report. The clip goes to the orchestrator, Gemini transcribes it and extracts the incident.
import { apiUrl, getConfiguredApiBaseUrl } from './client';

export interface VoiceReport {
  ok: boolean; error?: string; model?: string; transcript?: string; english?: string; language?: string;
  type?: string; severity?: string; place?: string; injured?: string; hazards?: string; summary?: string;
  location?: { lat: number; lon: number; name: string; source: string; confidence: number } | null;
}

export async function sendVoiceReport(clip: Blob, city: string): Promise<VoiceReport> {
  const base = getConfiguredApiBaseUrl();
  if (!base) return { ok: false, error: 'backend not configured' };
  const form = new FormData();
  form.append('file', clip, 'report.webm');
  form.append('city', city);
  try {
    const token = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim();
    const res = await fetch(apiUrl('/api/report/voice', base), { method: 'POST', body: form, headers: token ? { 'X-API-Token': token } : undefined });
    if (!res.ok) return { ok: false, error: `backend ${res.status}` };
    return await res.json() as VoiceReport;
  } catch {
    return { ok: false, error: 'backend not reachable' };
  }
}
