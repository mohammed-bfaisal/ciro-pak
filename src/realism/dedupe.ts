// Duplicate callers. A second call about the same thing nearby joins the open incident instead of making a new one.
import type { Incident, IncidentType } from '../ops/types';
import { distanceM } from '../console/units/geometry';

export interface Candidate { type: IncidentType; lat: number; lon: number; at: string }

export const DUP_RADIUS_M = 300;
export const DUP_WINDOW_MS = 10 * 60 * 1000;

export function findDuplicate(incidents: Incident[], cand: Candidate, radiusM = DUP_RADIUS_M, windowMs = DUP_WINDOW_MS): Incident | null {
  const t = Date.parse(cand.at);
  let best: { inc: Incident; d: number } | null = null;
  for (const inc of incidents) {
    if (inc.type !== cand.type || !inc.location) continue;
    if (inc.status === 'resolved' || inc.status === 'dismissed') continue;
    const age = t - Date.parse(inc.created_at);
    if (!Number.isFinite(age) || Math.abs(age) > windowMs) continue;
    const d = distanceM([inc.location.lon, inc.location.lat], [cand.lon, cand.lat]);
    if (d <= radiusM && (!best || d < best.d)) best = { inc, d };
  }
  return best?.inc ?? null;
}

/** The open incident with one more caller on it. More callers means more credibility and a little more priority. */
export function mergeCaller(inc: Incident, callId: string): Incident {
  return {
    ...inc,
    signal_ids: inc.signal_ids.includes(callId) ? inc.signal_ids : [...inc.signal_ids, callId],
    credibility: Math.min(0.99, (inc.credibility ?? 0.8) + 0.04),
    priority: Math.min(99, (inc.priority ?? 50) + 3),
  };
}
