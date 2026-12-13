// Hospitals for the map. Positions are real, read from the OpenStreetMap stations in fleet.json.
// ER bed counts are SIMULATED, there is no live hospital feed. They come from the hospital id, so they are stable.
import fleet from '../ops/fleet.json';

export interface Hospital { id: string; name: string; city: string; lat: number; lon: number; source: string }
export type ErLevel = 'open' | 'busy' | 'full';
export interface ErStatus { open: number; total: number; level: ErLevel }

const KEYWORDS = ['hospital', 'medical', 'pims', 'institute', 'clinic'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Hospitals that host an ambulance station, one per place. The ambulance service suffix is dropped. */
export function hospitalsFromFleet(data: { fleet: Record<string, Array<{ type: string; station?: string; position?: { lat: number; lon: number }; origin?: { sourceId?: string } }>> }): Hospital[] {
  const out = new Map<string, Hospital>();
  for (const [city, units] of Object.entries(data.fleet)) {
    for (const u of units) {
      const station = u.station?.trim();
      if (!station || !u.position || u.type !== 'ambulance') continue;
      if (!KEYWORDS.some((k) => station.toLowerCase().includes(k))) continue;
      const name = station.replace(/\s+Ambulance Service$/i, '');
      const id = `${city}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      if (!out.has(id)) out.set(id, { id, name, city, lat: u.position.lat, lon: u.position.lon, source: u.origin?.sourceId ?? 'OpenStreetMap' });
    }
  }
  return [...out.values()];
}

export const HOSPITALS: Hospital[] = hospitalsFromFleet(fleet as never);

/** Simulated ER status. Stable for a hospital, 6 to 30 beds, a share of them open. */
export function erStatus(h: Pick<Hospital, 'id'>): ErStatus {
  const r = hash(h.id);
  const total = 6 + (r % 25);
  const open = Math.floor(((r >>> 8) % 1000) / 1000 * (total + 1));
  const share = open / total;
  return { open, total, level: share <= 0.15 ? 'full' : share <= 0.4 ? 'busy' : 'open' };
}
