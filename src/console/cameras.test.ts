import { describe, expect, it } from 'vitest';
import { activeCameraIds, conePolygon, covers, licensed, type Camera } from './cameras';
import type { Incident } from '../ops/types';

const cam: Camera = { id: 'c', label: 'c', city: 'karachi', lat: 24.86, lon: 67.0, bearing_deg: 0, fov_deg: 90, range_m: 600, kind: 'virtual', licence: 'x', feed_url: null };
const inc = (lat: number, lon: number, status: Incident['status'] = 'new'): Incident => ({ id: 'i', type: 'fire', status, location: { lat, lon }, signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: 'x' });

describe('cameras', () => {
  it('drops cameras without a licence', () => {
    expect(licensed([cam, { ...cam, id: 'n', licence: '  ' }]).map((c) => c.id)).toEqual(['c']);
  });
  it('covers a point ahead and not behind or out of range', () => {
    expect(covers(cam, 24.86 + 300 / 111320, 67.0)).toBe(true);
    expect(covers(cam, 24.86 - 300 / 111320, 67.0)).toBe(false);
    expect(covers(cam, 24.86 + 900 / 111320, 67.0)).toBe(false);
  });
  it('glows only for open incidents inside the cone', () => {
    const ahead = 24.86 + 300 / 111320;
    expect(activeCameraIds([cam], [inc(ahead, 67.0)]).has('c')).toBe(true);
    expect(activeCameraIds([cam], [inc(ahead, 67.0, 'resolved')]).has('c')).toBe(false);
  });
  it('builds a closed cone ring that starts and ends at the camera', () => {
    const r = conePolygon(cam);
    expect(r[0]).toEqual([67.0, 24.86]);
    expect(r[r.length - 1]).toEqual([67.0, 24.86]);
    expect(r.length).toBe(13);
  });
});
