import { describe, expect, it } from 'vitest';
import type { Incident, UnitDelta } from '../ops/types';
import { planRules } from './autoResponse';

const inc = { id: 'i1', type: 'fire', status: 'new', severity: 'high', location: { lat: 24.86, lon: 67.0 }, signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: '2026-01-01T00:00:00Z' } as unknown as Incident;
const u = (id: string, type: string, lon: number): UnitDelta => ({ id, callsign: id, type, status: 'available', position: { lat: 24.86, lon } }) as unknown as UnitDelta;

describe('planRules', () => {
  it('sends the nearest free unit of each needed type', () => {
    const units = Object.fromEntries([u('F-far', 'fire_truck', 67.1), u('F-near', 'fire_truck', 67.01), u('A1', 'ambulance', 67.02), u('P1', 'police_unit', 67.03)].map((x) => [x.id, x]));
    const plan = planRules(inc, units, []);
    expect(plan.picks.map((p) => p.unitId)).toEqual(['F-near', 'A1']);
    expect(plan.unmet).toEqual([]);
  });
  it('reports what it could not fill', () => {
    const units = { F1: u('F1', 'fire_truck', 67.01) };
    const plan = planRules(inc, units, []);
    expect(plan.picks.length).toBe(1);
    expect(plan.unmet).toEqual(['ambulance']);
  });
});

import { traceLine } from './autoResponse';
describe('traceLine', () => {
  const cs = (id: unknown) => (id === 'ft-1' ? 'FIRE 1' : String(id));
  it('describes tool calls with the reason', () => {
    expect(traceLine({ type: 'tool_call', agent: 'specialist:fire_truck', step: 1, name: 'get_road_route', args: { unit_id: 'ft-1' }, why: 'compare roads' }, cs)).toEqual({ kind: 'tool', text: 'Routing FIRE 1 by road', why: 'compare roads', agent: 'specialist:fire_truck' });
  });
  it('shows refusals so the operator sees the agent correct itself', () => {
    expect(traceLine({ type: 'tool_result', step: 2, name: 'dispatch_unit', result: { ok: false, error: 'unit is en_route, not free' } }, cs)?.kind).toBe('refused');
  });
  it('hides fallback finals', () => {
    expect(traceLine({ type: 'final', provider: 'fallback', dispatches: [], flags: [] }, cs)).toBeNull();
  });
});

describe('agent team lines', () => {
  const cs = (id: unknown) => String(id).toUpperCase();
  it('shows spawns and reports, hides the spawn tool calls', () => {
    expect(traceLine({ type: 'spawn', agent: 'intel', parent: 'commander', task: 'risks' }, cs)?.kind).toBe('spawn');
    expect(traceLine({ type: 'tool_call', agent: 'commander', step: 1, name: 'ask_intel_agent', args: {}, why: '' }, cs)).toBeNull();
    const r = traceLine({ type: 'agent_done', agent: 'specialist:ambulance', steps: 3, source: 'gemini', result: { unit_id: 'am-2', callsign: 'AMB 2', backup_unit_id: 'am-1', why: 'keep AMB 1' } }, cs);
    expect(r).toMatchObject({ kind: 'report', text: 'Recommends AMB 2, backup AM-1', agent: 'specialist:ambulance' });
  });
});
