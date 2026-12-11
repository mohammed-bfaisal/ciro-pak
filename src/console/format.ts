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
