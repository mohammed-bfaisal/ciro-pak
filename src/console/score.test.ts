import { describe, expect, it } from 'vitest';
import type { Assignment, Incident, Suggestion } from '../ops/types';
import { buildRows, coachingLines, kMix, scoreIncident, totalScore } from './score';

const inc = (over: Partial<Incident> = {}): Incident => ({
  id: 'i1', type: 'medical', status: 'dispatched', severity: 'high', priority: 80,
  signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: '2026-01-01T00:00:00Z', ...over,
});

describe('F-09', () => {
  it('scores P/100 * 100 * time factor * kmix', () => {
    // high deadline 480 s. t 120 gives 1 - 120/960 = 0.875. priority 80. medical high needs 1 ambulance.
    expect(scoreIncident({ incident: inc(), dispatchSeconds: 120, assignedTypes: ['ambulance'] })).toBe(70);
  });
  it('is zero at or after twice the deadline and when nothing was sent', () => {
    expect(scoreIncident({ incident: inc(), dispatchSeconds: 960, assignedTypes: ['ambulance'] })).toBe(0);
    expect(scoreIncident({ incident: inc(), assignedTypes: [] })).toBe(0);
  });
  it('dismissals score flat values', () => {
    expect(scoreIncident({ incident: inc({ status: 'dismissed' }), assignedTypes: [] })).toBe(-50);
    expect(scoreIncident({ incident: inc({ status: 'dismissed' }), assignedTypes: [], falseCall: true })).toBe(20);
  });
  it('kmix is 1, 0.6 or 0.2', () => {
    const fire = inc({ type: 'fire', severity: 'high' }); // needs fire_truck, ambulance
    expect(kMix(fire, ['fire_truck', 'ambulance'])).toBe(1);
    expect(kMix(fire, ['fire_truck'])).toBe(0.6);
    expect(kMix(fire, ['police_unit'])).toBe(0.2);
  });
});

describe('report rows', () => {
  const a: Assignment = { id: 'a1', unit_id: 'u1', incident_id: 'i1', eta_s: 60, created_by: 'operator', confirmed_at: '2026-01-01T00:02:00Z' };
  const s: Suggestion[] = [{ id: 's1', kind: 'dispatch', payload: { incident_id: 'i1' }, reason: 'r', confidence: 0.8, status: 'rejected' }];
  const rows = buildRows({ incidents: [inc()], assignments: [a], suggestions: s, unitTypeOf: () => 'ambulance', callsignOf: (id) => id.toUpperCase() });
  it('builds one row with timing and counts', () => {
    expect(rows.length).toBe(1);
    expect(rows[0].dispatchSeconds).toBe(120);
    expect(rows[0].units).toEqual(['U1']);
    expect(rows[0].aiRejected).toBe(1);
    expect(totalScore(rows)).toBe(70);
  });
  it('always returns three coaching lines', () => {
    expect(coachingLines(rows).length).toBe(3);
    expect(coachingLines([]).length).toBe(3);
  });
});
