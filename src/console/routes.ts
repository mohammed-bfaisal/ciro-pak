// Route helpers for the map. Pure, no map and no DOM.
import { buildRoute, distanceM, pointAt, projectOnRoute, type LngLat } from './units/geometry';

/** Part of a route that is still ahead of `from`. Starts at `from` itself. */
export function remainingCoords(coords: LngLat[], from: LngLat): LngLat[] {
  if (coords.length < 2) return coords;
  const route = buildRoute(coords);
  const d = projectOnRoute(route, from);
  const ahead = coords.filter((_, i) => route.cum[i] > d);
  return [from, ...ahead];
}

export function lengthM(coords: LngLat[]): number {
  let n = 0;
  for (let i = 1; i < coords.length; i += 1) n += distanceM(coords[i - 1], coords[i]);
  return n;
}

export function midpoint(coords: LngLat[]): LngLat {
  if (coords.length === 0) return [0, 0];
  const r = buildRoute(coords);
  return pointAt(r, r.length / 2).pos;
}

export function formatKm(m: number): string {
  return m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

export function formatEta(s: number): string {
  if (s < 90) return `${Math.max(1, Math.round(s))} s`;
  return `${Math.round(s / 60)} min`;
}

/** A point `metres` away from `p` along compass `bearing` in degrees. Flat maths, fine at city scale. */
export function offsetPoint(p: { lat: number; lon: number }, bearing: number, metres: number): { lat: number; lon: number } {
  const rad = (bearing * Math.PI) / 180;
  const dLat = (metres * Math.cos(rad)) / 111320;
  const dLon = (metres * Math.sin(rad)) / (111320 * Math.cos((p.lat * Math.PI) / 180));
  return { lat: p.lat + dLat, lon: p.lon + dLon };
}
