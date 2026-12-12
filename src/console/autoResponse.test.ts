import { describe, expect, it } from 'vitest';
import type { Incident, UnitDelta } from '../ops/types';
import { planRules } from './autoResponse';

const inc = { id: 'i1', type: 'fire', status: 'new', severity: 'high', location: { lat: 24.86, lon: 67.0 }, signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: '2026-01-01T00:00:00Z' } as unknown as Incident;
const u = (id: string, type: string, lon: number): UnitDelta => ({ id, callsign: id, type, status: 'available', position: { lat: 24.86, lon } }) as unknown as UnitDelta;

describe('planRules', () => {
  it('sends the nearest free unit of each needed type', () => {
    const units = Object.fromEntries([u('F-far', 'fire_truck', 67.1), u('F-near', 'fire_truck', 67.01), u('A1', 'ambulance', 67.02), u('P1', 'police_unit', 67.03)].map((x) => [x.id, x]));
    const plan = planRules(inc, units, []);
    expect(plan.picks.map((p) => p.unitId)).toEqual(['F-near', 'A1', 'P1']);
    expect(plan.unmet).toEqual([]);
  });
  it('reports what it could not fill', () => {
    const units = { F1: u('F1', 'fire_truck', 67.01) };
    const plan = planRules(inc, units, []);
    expect(plan.picks.length).toBe(1);
    expect(plan.unmet).toEqual(['ambulance', 'police_unit']);
  });
});
