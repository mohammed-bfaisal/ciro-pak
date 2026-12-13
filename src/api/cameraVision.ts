// Asks Gemini what one camera still shows, through the orchestrator.
import { apiUrl, getConfiguredApiBaseUrl } from './client';

export interface CameraVision {
  camera?: string | null; camera_name?: string; covers_scene?: boolean; vision_model?: string | null;
  sees?: string[]; hazards?: string[]; matches_report?: 'yes' | 'no' | 'unclear'; traffic?: string | null; note?: string;
}

export async function askCameraVision(body: { lat: number; lon: number; camera_id: string; type?: string; description?: string }): Promise<{ ok: true; data: CameraVision } | { ok: false; error: string }> {
  const base = getConfiguredApiBaseUrl();
  if (!base) return { ok: false, error: 'The backend is not configured.' };
  try {
    const token = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim();
    const res = await fetch(apiUrl('/api/cameras/vision', base), {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-API-Token': token } : {}) }, body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, error: `The backend answered ${res.status}.` };
    return { ok: true, data: (await res.json()) as CameraVision };
  } catch {
    return { ok: false, error: 'The backend is not reachable.' };
  }
}
