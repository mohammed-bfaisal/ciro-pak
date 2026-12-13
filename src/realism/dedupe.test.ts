import { describe, expect, it } from 'vitest';
import type { Incident } from '../ops/types';
import { findDuplicate, mergeCaller } from './dedupe';

const base: Incident = { id: 'i1', type: 'fire', status: 'dispatched', location: { lat: 24.86, lon: 67.0 }, signal_ids: ['c1'], assignment_ids: [], verdict_ids: [], credibility: 0.85, priority: 90, created_at: '2026-12-13T08:00:00Z' };
const cand = { type: 'fire' as const, lat: 24.8603, lon: 67.0002, at: '2026-12-13T08:03:00Z' };

describe('dedupe', () => {
  it('finds an open incident of the same type nearby and recent', () => {
    expect(findDuplicate([base], cand)?.id).toBe('i1');
  });
  it('ignores another type, a far place, an old call and a closed incident', () => {
    expect(findDuplicate([base], { ...cand, type: 'flood' })).toBeNull();
    expect(findDuplicate([base], { ...cand, lat: 24.9 })).toBeNull();
    expect(findDuplicate([base], { ...cand, at: '2026-12-13T08:30:00Z' })).toBeNull();
    expect(findDuplicate([{ ...base, status: 'resolved' }], cand)).toBeNull();
  });
  it('picks the closest of two', () => {
    const far: Incident = { ...base, id: 'i2', location: { lat: 24.8615, lon: 67.0 } };
    expect(findDuplicate([far, base], cand)?.id).toBe('i1');
  });
  it('adds the caller once and raises credibility but never past 0.99', () => {
    const m = mergeCaller(base, 'c2');
    expect(m.signal_ids).toEqual(['c1', 'c2']);
    expect(m.credibility).toBeCloseTo(0.89);
    expect(mergeCaller(mergeCaller(m, 'c2'), 'c3').signal_ids).toHaveLength(3);
    expect(mergeCaller({ ...base, credibility: 0.98 }, 'c9').credibility).toBe(0.99);
  });
});
