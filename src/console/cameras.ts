// Camera catalog helpers (spec 7.2, FR-CAM-001). Pure, no map code.
import catalog from '../ops/cameras.json';
import type { Incident } from '../ops/types';
import { bearingDeg, distanceM } from './units/geometry';

export interface Camera {
  id: string; label: string; city: string; lat: number; lon: number;
  bearing_deg: number; fov_deg: number; range_m: number; kind: string; licence: string; feed_url: string | null; still?: string;
}

/** FR-CAM-001. A camera with no licence is never shown or sampled. */
export function licensed(cams: Camera[]): Camera[] {
  return cams.filter((c) => typeof c.licence === 'string' && c.licence.trim().length > 0);
}

export const CAMERAS: Camera[] = licensed((catalog as { cameras: Camera[] }).cameras);

const angleDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d <= 180 ? d : 360 - d;
};

export function covers(cam: Camera, lat: number, lon: number): boolean {
  const d = distanceM([cam.lon, cam.lat], [lon, lat]);
  if (d > cam.range_m) return false;
  if (d < 1) return true;
  return angleDiff(cam.bearing_deg, bearingDeg([cam.lon, cam.lat], [lon, lat])) <= cam.fov_deg / 2;
}

/** Ids of cameras whose cone contains an open incident. They glow on the map. */
export function activeCameraIds(cams: Camera[], incidents: Incident[]): Set<string> {
  const open = incidents.filter((i) => i.location && i.status !== 'resolved' && i.status !== 'dismissed');
  return new Set(cams.filter((c) => open.some((i) => covers(c, i.location!.lat, i.location!.lon))).map((c) => c.id));
}

/** Pie slice polygon for the view cone. Ring of [lng, lat], closed. */
export function conePolygon(cam: Camera, steps = 10): [number, number][] {
  const ring: [number, number][] = [[cam.lon, cam.lat]];
  const start = cam.bearing_deg - cam.fov_deg / 2;
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos((cam.lat * Math.PI) / 180);
  for (let k = 0; k <= steps; k += 1) {
    const b = ((start + (cam.fov_deg * k) / steps) * Math.PI) / 180;
    ring.push([cam.lon + (cam.range_m * Math.sin(b)) / mPerDegLon, cam.lat + (cam.range_m * Math.cos(b)) / mPerDegLat]);
  }
  ring.push([cam.lon, cam.lat]);
  return ring;
}
