// Route maths for unit movement (FR-MAP-001). Pure functions, no map and no DOM.
export type LngLat = [number, number];

export interface Route {
  coords: LngLat[];
  /** cum[i] is the distance in metres from the start to coords[i]. */
  cum: number[];
  length: number;
}

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing in degrees, 0 is north. */
export function bearingDeg(a: LngLat, b: LngLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function buildRoute(coords: LngLat[]): Route {
  const cum = [0];
  for (let i = 1; i < coords.length; i += 1) cum.push(cum[i - 1] + distanceM(coords[i - 1], coords[i]));
  return { coords, cum, length: cum[cum.length - 1] ?? 0 };
}

/** Position and heading at `dist` metres along the route. The distance is clamped to the route. */
export function pointAt(route: Route, dist: number): { pos: LngLat; bearing: number } {
  const { coords, cum, length } = route;
  if (coords.length === 0) return { pos: [0, 0], bearing: 0 };
  if (coords.length === 1 || length === 0) return { pos: coords[0], bearing: 0 };
  const d = Math.min(Math.max(dist, 0), length);
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i += 1;
  const seg = cum[i] - cum[i - 1] || 1;
  const t = (d - cum[i - 1]) / seg;
  const a = coords[i - 1];
  const b = coords[i];
  return { pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: bearingDeg(a, b) };
}

/** Distance along the route of the point nearest to `p`. Uses a flat projection per segment, fine at city scale. */
export function projectOnRoute(route: Route, p: LngLat): number {
  const { coords, cum } = route;
  if (coords.length < 2) return 0;
  const k = Math.cos(rad(p[1]));
  let best = Infinity;
  let bestDist = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const ax = coords[i - 1][0] * k, ay = coords[i - 1][1];
    const bx = coords[i][0] * k, by = coords[i][1];
    const px = p[0] * k, py = p[1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
    const cx = ax + dx * t, cy = ay + dy * t;
    const d2 = (px - cx) ** 2 + (py - cy) ** 2;
    if (d2 < best) {
      best = d2;
      bestDist = cum[i - 1] + (cum[i] - cum[i - 1]) * t;
    }
  }
  return bestDist;
}
