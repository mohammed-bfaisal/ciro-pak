import { describe, expect, it } from 'vitest';
import { bearingDeg, buildRoute, distanceM, pointAt, projectOnRoute, type LngLat } from './geometry';
import { GLIDE_MS, UnitAnimator } from './UnitAnimator';

// An L shaped route, 1 km east then 1 km north near Karachi.
const A: LngLat = [67.0, 24.86];
const B: LngLat = [67.00985, 24.86];
const C: LngLat = [67.00985, 24.86905];
const route = buildRoute([A, B, C]);
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b) <= tol).toBe(true);

describe('geometry', () => {
  it('measures distance and bearing', () => {
    near(distanceM(A, B), 1000, 15);
    near(bearingDeg(A, B), 90, 0.5);
    near(bearingDeg(B, C), 0, 0.5);
  });
  it('builds cumulative distances', () => {
    near(route.length, 2000, 30);
    expect(route.cum[0]).toBe(0);
  });
  it('walks along the polyline, not a straight line', () => {
    const mid = pointAt(route, route.cum[1]);
    near(mid.pos[0], B[0], 1e-6);
    near(mid.pos[1], B[1], 1e-6);
    const quarter = pointAt(route, route.length * 0.75);
    near(quarter.pos[0], B[0], 1e-4); // still on the north leg
    near(quarter.bearing, 0, 0.5);
  });
  it('clamps beyond the ends', () => {
    expect(pointAt(route, -50).pos).toEqual(A);
    expect(pointAt(route, 1e9).pos).toEqual(C);
  });
  it('projects a point back onto the route', () => {
    near(projectOnRoute(route, [67.0049, 24.8601]), 500, 40);
    near(projectOnRoute(route, [67.0099, 24.8645]), 1500, 60);
  });
});

describe('UnitAnimator', () => {
  it('eases along the route and ends at the target', () => {
    const a = new UnitAnimator();
    a.update('u', A, 0, [A, B, C], 'r1');
    a.update('u', B, 0, [A, B, C], 'r1');
    const half = a.frames(GLIDE_MS / 2)[0];
    expect(half.pos[0] > A[0] && half.pos[0] < B[0]).toBe(true);
    near(half.pos[1], A[1], 1e-6);
    const end = a.frames(GLIDE_MS + 10)[0];
    near(end.pos[0], B[0], 1e-6);
    expect(a.active).toBe(false);
  });
  it('turns a corner without cutting it', () => {
    const a = new UnitAnimator();
    a.update('u', A, 0, [A, B, C], 'r1');
    a.update('u', C, 0, [A, B, C], 'r1');
    const f = a.frames(GLIDE_MS * 0.6)[0];
    const straight = [A[0] + (C[0] - A[0]) * 0.8, A[1] + (C[1] - A[1]) * 0.8];
    expect(Math.abs(f.pos[0] - straight[0]) > 1e-5 || Math.abs(f.pos[1] - straight[1]) > 1e-5).toBe(true);
  });
  it('falls back to a straight ease when there is no route', () => {
    const a = new UnitAnimator();
    a.update('u', A, 0);
    a.update('u', B, 0);
    const f = a.frames(GLIDE_MS / 2)[0];
    expect(f.pos[0] > A[0] && f.pos[0] < B[0]).toBe(true);
    near(f.bearing, 90, 1);
  });
  it('removes units', () => {
    const a = new UnitAnimator();
    a.update('u', A, 0);
    a.remove('u');
    expect(a.size).toBe(0);
  });
});
