// Flood road closures. A flood incident closes the roads around it, SIMULATED. Routes through the circle take a detour.
import { create } from 'zustand';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import type { LngLat } from '../console/units/geometry';

export const CLOSURE_RADIUS_M = 400;
export const DETOUR_FACTOR = 1.5;
export const DETOUR_EXTRA_S = 120;

export interface Closure { id: string; incidentId: string; lat: number; lon: number; r: number }

interface ClosureState {
  closures: Closure[];
  add: (c: Closure) => void;
  remove: (incidentId: string) => void;
  reset: () => void;
}

export const useClosureStore = create<ClosureState>((set) => ({
  closures: [],
  add: (c) => set((s) => (s.closures.some((x) => x.incidentId === c.incidentId) ? s : { closures: [...s.closures, c] })),
  remove: (incidentId) => set((s) => ({ closures: s.closures.filter((c) => c.incidentId !== incidentId) })),
  reset: () => set({ closures: [] }),
}));

export function closureCircle(lat: number, lon: number, r: number, steps = 48): Polygon {
  const dLat = r / 111_320;
  const dLon = r / (111_320 * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export function closuresToGeoJson(list: Closure[]): FeatureCollection<Polygon> {
  return { type: 'FeatureCollection', features: list.map<Feature<Polygon>>((c) => ({ type: 'Feature', properties: { id: c.id }, geometry: closureCircle(c.lat, c.lon, c.r) })) };
}

/** Distance in metres from a point to a segment, on a small flat patch. */
function pointToSegmentM(p: LngLat, a: LngLat, b: LngLat): number {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1], bx = (b[0] - p[0]) * k, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + dx * t, ay + dy * t) * 111_320;
}

export function routeCrosses(coords: LngLat[], c: Pick<Closure, 'lat' | 'lon' | 'r'>): boolean {
  const p: LngLat = [c.lon, c.lat];
  for (let i = 1; i < coords.length; i += 1) if (pointToSegmentM(p, coords[i - 1], coords[i]) <= c.r) return true;
  return false;
}

export function detourEta(etaS: number): number {
  return Math.round(etaS * DETOUR_FACTOR + DETOUR_EXTRA_S);
}
