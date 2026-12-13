import { describe, expect, it } from 'vitest';
import { summariseRoutes } from './routeSummary';

const closure = { lat: 24.86, lon: 67.0, r: 400 };
describe('summariseRoutes', () => {
  it('converts metres to km and finds the fastest arrival', () => {
    const s = summariseRoutes([{ callsign: 'A1', type: 'ambulance', roadM: 3000, etaS: 300 }, { callsign: 'P2', type: 'police', roadM: 1500, etaS: 120 }], []);
    expect(s.rows[0].km).toBe(3);
    expect(s.fastestS).toBe(120);
    expect(s.detours).toBe(0);
  });
  it('marks a route through a closure and slows it', () => {
    const s = summariseRoutes([{ callsign: 'A1', type: 'ambulance', etaS: 100, coords: [[66.99, 24.86], [67.01, 24.86]] }], [closure]);
    expect(s.rows[0].detour).toBe(true);
    expect(s.rows[0].etaS).toBe(270);
  });
  it('estimates from the straight line when there is no road route', () => {
    const s = summariseRoutes([{ callsign: 'F2', type: 'fire_truck', straightM: 800 }], []);
    expect(s.rows[0].road).toBe(false);
    expect(s.rows[0].km).toBe(0.8);
    expect(s.rows[0].etaS).toBe(100);
  });
  it('handles no picks', () => {
    expect(summariseRoutes([], []).fastestS).toBeNull();
  });
});
