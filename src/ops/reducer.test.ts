import { describe, expect, it } from 'vitest';
import { initialOpsState, opsReducer } from './reducer';
import type { Incident, OpsEvent, Verdict } from './types';

const AT = '2026-12-11T10:00:00Z';
const inc: Incident = { id: 'i1', type: 'fire', status: 'new', signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: AT };
const ver: Verdict = { id: 'v1', camera_id: 'c1', detections: [], labels: [], method: 'yolov4-tiny', created_at: AT };
const asg = { id: 'a1', unit_id: 'u1', incident_id: 'i1', eta_s: 100, created_by: 'operator' as const, confirmed_at: AT };
type Body<T> = T extends unknown ? Omit<T, 'seq' | 'at'> : never;
const run = (evs: Array<Body<OpsEvent>>) =>
  evs.reduce((s, e, i) => opsReducer(s, { seq: i, at: AT, ...e } as OpsEvent), initialOpsState);

describe('opsReducer', () => {
  it('shift.started sets the shift', () => {
    const s = run([{ type: 'shift.started', shift: { id: 's1', mode: 'live', city: 'karachi', started_at: AT, speed: 1 } }]);
    expect(s.shift?.id).toBe('s1');
  });
  it('tracks a call from partial to final transcript', () => {
    const s = run([
      { type: 'call.received', call: { id: 'c1', started_at: AT } },
      { type: 'call.transcript.partial', callId: 'c1', text: 'fire in' },
      { type: 'call.transcript.final', callId: 'c1', text: 'fire in Saddar', lang: 'en' },
    ]);
    expect(s.calls.c1.partial).toBe('');
    expect(s.calls.c1.final).toEqual({ text: 'fire in Saddar', lang: 'en' });
  });
  it('ignores a transcript for an unknown call', () => {
    const s = run([{ type: 'call.transcript.partial', callId: 'zz', text: 'x' }]);
    expect(s.calls).toEqual({});
  });
  it('creates and updates incidents', () => {
    const s = run([{ type: 'incident.created', incident: inc }, { type: 'incident.updated', incident: { ...inc, severity: 'high' } }]);
    expect(s.incidents.i1.severity).toBe('high');
  });
  it('suggestions are stored and resolved in place', () => {
    const sg = { id: 'g1', kind: 'dispatch' as const, payload: {}, reason: 'r', confidence: 0.5, status: 'open' as const };
    const s = run([{ type: 'suggestion.created', suggestion: sg }, { type: 'suggestion.resolved', suggestion: { ...sg, status: 'accepted' } }]);
    expect(s.suggestions.g1.status).toBe('accepted');
  });
  it('assignment.cleared removes it', () => {
    const s = run([{ type: 'assignment.created', assignment: asg }, { type: 'assignment.cleared', assignment: asg }]);
    expect(s.assignments).toEqual({});
  });
  it('unit.updated merges deltas', () => {
    const s = run([
      { type: 'unit.updated', unit: { id: 'u1', status: 'en_route', heading: 10 } },
      { type: 'unit.updated', unit: { id: 'u1', position: { lat: 1, lon: 2 } } },
    ]);
    expect(s.units.u1).toEqual({ id: 'u1', status: 'en_route', heading: 10, position: { lat: 1, lon: 2 } });
  });
  it('verdict goes from pending to ready', () => {
    const a = run([{ type: 'verdict.pending', verdict: ver }]);
    expect(a.verdicts.v1.pending).toBe(true);
    const b = run([{ type: 'verdict.pending', verdict: ver }, { type: 'verdict.ready', verdict: ver }]);
    expect(b.verdicts.v1.pending).toBe(false);
  });
  it('brief, pressure, source health and shift end', () => {
    const s = run([
      { type: 'brief.updated', brief: { sentences: ['a'], generated_by: 'x' } },
      { type: 'pressure.updated', value: 40, trend: 1 },
      { type: 'source.health', source: 'osrm', status: 'down' },
      { type: 'shift.ended', report: { shift_id: 's1', incidents_total: 2 } },
    ]);
    expect(s.brief?.sentences).toEqual(['a']);
    expect(s.pressure).toEqual({ value: 40, trend: 1 });
    expect(s.sources.osrm).toBe('down');
    expect(s.report?.incidents_total).toBe(2);
  });
  it('applies each seq once and flags gaps', () => {
    const e = (seq: number): OpsEvent => ({ seq, at: AT, type: 'pressure.updated', value: seq, trend: 0 });
    let s = opsReducer(initialOpsState, e(0));
    s = opsReducer(s, e(0));
    expect(s.lastSeq).toBe(0);
    s = opsReducer(s, e(3));
    expect(s.gap).toBe(true);
    expect(s.pressure.value).toBe(3);
  });
  it('tracks the newest event time', () => {
    const s = run([{ type: 'pressure.updated', value: 1, trend: 0 }, { type: 'pressure.updated', value: 2, trend: 0 }]);
    expect(s.lastAt).toBe(AT);
  });
  it('a new shift resets state', () => {
    const s = run([
      { type: 'incident.created', incident: inc },
      { type: 'shift.started', shift: { id: 's2', mode: 'training', city: 'lahore', started_at: AT, speed: 4 } },
    ]);
    expect(s.incidents).toEqual({});
    expect(s.lastSeq).toBe(1);
  });
});
