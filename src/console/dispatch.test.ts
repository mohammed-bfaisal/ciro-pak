import { describe, expect, it } from 'vitest';
import { buildDispatch, canDispatch, etaSeconds, stepToward } from './dispatch';
import type { Incident, UnitDelta } from '../ops/types';

const unit: UnitDelta = { id: 'amb-1', type: 'ambulance', status: 'available', position: { lat: 24.86, lon: 67.0 } };
const inc: Incident = { id: 'i1', type: 'medical', status: 'new', location: { lat: 24.87, lon: 67.0 }, signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: '2026-01-01T09:00:00Z' };

describe('dispatch', () => {
  it('allows a free unit and an open incident', () => {
    expect(canDispatch(unit, inc).ok).toBe(true);
  });
  it('refuses busy units, closed incidents and missing positions', () => {
    expect(canDispatch({ ...unit, status: 'en_route' }, inc).ok).toBe(false);
    expect(canDispatch(unit, { ...inc, status: 'resolved' }).ok).toBe(false);
    expect(canDispatch({ ...unit, position: undefined }, inc).ok).toBe(false);
    expect(canDispatch(unit, undefined).reason).toBe('Unknown incident');
  });
  it('estimates ETA from distance at urban speed with a floor', () => {
    const eta = etaSeconds(unit, inc);
    expect(eta > 100 && eta < 180).toBe(true);
    expect(etaSeconds(unit, { ...inc, location: { lat: 24.86, lon: 67.0 } })).toBe(10);
  });
  it('builds three linked events', () => {
    const evs = buildDispatch(unit, inc, '2026-01-01T09:01:00Z', 'a-op-1');
    expect(evs.map((e) => e.type)).toEqual(['assignment.created', 'incident.updated', 'unit.updated']);
    const created = evs[0] as { assignment: { created_by: string; unit_id: string } };
    expect(created.assignment.created_by).toBe('operator');
    expect(created.assignment.unit_id).toBe('amb-1');
    const updated = evs[1] as { incident: Incident };
    expect(updated.incident.status).toBe('dispatched');
    expect(updated.incident.assignment_ids).toEqual(['a-op-1']);
  });
  it('builds nothing for a refused pair', () => {
    expect(buildDispatch({ ...unit, status: 'on_scene' }, inc, 'x', 'a').length).toBe(0);
  });
  it('steps toward a target and arrives', () => {
    const s1 = stepToward({ lat: 24.86, lon: 67.0 }, { lat: 24.87, lon: 67.0 }, 500);
    expect(s1.arrived).toBe(false);
    expect(s1.position.lat > 24.86 && s1.position.lat < 24.87).toBe(true);
    expect(stepToward({ lat: 24.86, lon: 67.0 }, { lat: 24.8601, lon: 67.0 }, 500).arrived).toBe(true);
  });
});
