// Pure helpers for the CCTV panel. A timeline comes from camera-verification/analyze_clip.py.
export interface TimelineBox { id: number; label: string; box: [number, number, number, number]; kmh: number | null }
export interface TimelineFrame { t: number; boxes: TimelineBox[] }
export interface Timeline {
  source: 'simulated' | 'real';
  label: string;
  width: number;
  height: number;
  limit_kmh: number;
  metres_per_px: number;
  frames: TimelineFrame[];
  credit?: string;
  limit_note?: string;
}

/** Newest frame at or before t. Null before the first frame or when t is past the last frame by more than 0.5 s. */
export function frameAt(tl: Timeline, t: number): TimelineFrame | null {
  const f = tl.frames;
  if (f.length === 0 || t < f[0].t) return null;
  let lo = 0, hi = f.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (f[mid].t <= t) lo = mid; else hi = mid - 1;
  }
  return t - f[lo].t > 0.5 ? null : f[lo];
}

export function overLimit(frame: TimelineFrame | null, limit: number): TimelineBox[] {
  return (frame?.boxes ?? []).filter((b) => b.kmh !== null && b.kmh > limit);
}

export const FLAG_FRAMES = 8;

/** Count in a row frames above the limit per vehicle id. Vehicles not over the limit reset to zero. */
export function nextStreaks(prev: Record<number, number>, frame: TimelineFrame | null, limit: number): Record<number, number> {
  const next: Record<number, number> = {};
  for (const b of frame?.boxes ?? []) {
    if (b.kmh !== null && b.kmh > limit) next[b.id] = (prev[b.id] ?? 0) + 1;
  }
  return next;
}

/** The vehicle to flag. The fastest one that has been over the limit for FLAG_FRAMES frames in a row. */
export function flaggedVehicle(streaks: Record<number, number>, frame: TimelineFrame | null): TimelineBox | null {
  const hot = (frame?.boxes ?? []).filter((b) => (streaks[b.id] ?? 0) >= FLAG_FRAMES);
  return hot.sort((a, b) => (b.kmh ?? 0) - (a.kmh ?? 0))[0] ?? null;
}
