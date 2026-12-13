import { describe, expect, it } from 'vitest';
import { HOSPITALS, erStatus, hospitalsFromFleet } from './hospitals';

describe('hospitals', () => {
  it('reads real hospitals from the fleet, one per place', () => {
    const khi = HOSPITALS.filter((h) => h.city === 'karachi');
    expect(khi.length).toBeGreaterThanOrEqual(8);
    expect(khi.map((h) => h.name)).toContain('Civil Hospital Karachi');
    expect(new Set(HOSPITALS.map((h) => h.id)).size).toBe(HOSPITALS.length);
    expect(HOSPITALS.every((h) => h.source.length > 0 && Number.isFinite(h.lat))).toBe(true);
  });
  it('drops the ambulance service suffix and ignores non hospital stations', () => {
    const list = hospitalsFromFleet({ fleet: { karachi: [
      { type: 'ambulance', station: 'ISM Hospital Ambulance Service', position: { lat: 1, lon: 2 } },
      { type: 'ambulance', station: 'Edhi Centre', position: { lat: 1, lon: 2 } },
      { type: 'police_unit', station: 'Some Hospital', position: { lat: 1, lon: 2 } },
    ] } });
    expect(list.map((h) => h.name)).toEqual(['ISM Hospital']);
  });
  it('simulated ER status is stable and within bounds', () => {
    for (const h of HOSPITALS) {
      const a = erStatus(h); const b = erStatus(h);
      expect(a).toEqual(b);
      expect(a.total).toBeGreaterThanOrEqual(6);
      expect(a.open).toBeGreaterThanOrEqual(0);
      expect(a.open).toBeLessThanOrEqual(a.total);
    }
  });
});
