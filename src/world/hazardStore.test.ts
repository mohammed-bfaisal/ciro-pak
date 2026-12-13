import { describe, expect, it } from 'vitest';
import { effectiveHazards, stormAlert, stormHours, type HazardData } from './hazardStore';

const REAL: HazardData = {
  source: 'Open-Meteo and USGS', fetched_at: '2026-12-13T03:00:00Z', now: {}, errors: {}, quakes: [],
  forecast: [{ t: '2026-12-13T08:00', mm: 0, temp: 24 }],
  alerts: [{ kind: 'heat', level: 'watch', text: 'Heat watch.' }, { kind: 'flood', level: 'watch', text: 'Real flood watch.' }],
};

describe('hazard store helpers', () => {
  it('makes a 24 hour storm with a 12 mm peak', () => {
    const h = stormHours(new Date('2026-12-13T08:00:00Z'));
    expect(h).toHaveLength(24);
    expect(Math.max(...h.map((x) => x.mm))).toBe(12);
  });
  it('labels the storm alert as simulated', () => {
    const a = stormAlert(stormHours());
    expect(a.simulated).toBe(true);
    expect(a.text).toMatch(/Simulated flood warning/);
  });
  it('shows real data when the storm is off', () => {
    const e = effectiveHazards(REAL, false);
    expect(e.alerts).toHaveLength(2);
    expect(e.hours[0].mm).toBe(0);
  });
  it('swaps the flood alert for the simulated one and keeps other real alerts', () => {
    const e = effectiveHazards(REAL, true);
    expect(e.alerts.map((a) => a.kind)).toEqual(['flood', 'heat']);
    expect(e.alerts[0].simulated).toBe(true);
  });
  it('copes with no data yet', () => {
    expect(effectiveHazards(null, false)).toEqual({ hours: [], alerts: [] });
  });
});
