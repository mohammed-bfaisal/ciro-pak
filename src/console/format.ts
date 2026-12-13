/** mm:ss, or h:mm:ss past an hour. Negative values show as 0:00. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

export function shiftSeconds(startedAt: string | undefined, lastAt: string | null): number {
  if (!startedAt || !lastAt) return 0;
  return (Date.parse(lastAt) - Date.parse(startedAt)) / 1000;
}

export type Health = 'ok' | 'degraded' | 'down';
/** The worst status wins. No sources reported means ok. */
export function worstHealth(sources: Record<string, Health>): Health {
  const v = Object.values(sources);
  if (v.includes('down')) return 'down';
  if (v.includes('degraded')) return 'degraded';
  return 'ok';
}

const WEIGHT: Record<string, number> = { low: 5, medium: 10, high: 18, critical: 28 };

/** City pressure worked out from the open incidents, for when no server is sending it. 0 to 100. */
export function derivedPressure(incidents: { status: string; severity?: string }[]): number {
  let total = 0;
  for (const i of incidents) if (i.status !== 'resolved' && i.status !== 'dismissed') total += WEIGHT[i.severity ?? 'medium'] ?? 10;
  return Math.min(100, total);
}
