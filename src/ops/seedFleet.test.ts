import { describe, expect, it } from 'vitest';
import { useOpsStore } from './opsStore';
import { liveFleet, seedFleet } from './seedFleet';

describe('live fleet', () => {
  it('karachi has station units and training units of every main type', () => {
    const f = liveFleet('karachi');
    const types = new Set(f.map((u) => u.type));
    for (const t of ['ambulance', 'fire_truck', 'police_unit', 'rescue_team']) expect(types.has(t as never)).toBe(true);
    expect(f.filter((u) => u.type === 'ambulance').length).toBeGreaterThan(1);
    expect(f.every((u) => u.status === 'available' && u.position && u.station)).toBe(true);
    expect(new Set(f.map((u) => u.callsign)).size).toBe(f.length);
    expect(f.length).toBeGreaterThan(40);
  });
  it('seeds the store once, without duplicates', () => {
    useOpsStore.getState().reset();
    const n = seedFleet('karachi');
    expect(n).toBe(liveFleet('karachi').length);
    expect(seedFleet('karachi')).toBe(0);
    expect(Object.keys(useOpsStore.getState().units).length).toBe(n);
  });
});
