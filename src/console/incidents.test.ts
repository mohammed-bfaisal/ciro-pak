import { describe, expect, it } from 'vitest';
import { deadlineMs, isUrgent, needChips, priorityOf, remainingFraction, sortQueue, titleOf } from './incidents';
import type { Incident } from '../ops/types';

const base: Incident = { id: 'a', type: 'fire', status: 'new', signal_ids: [], assignment_ids: [], verdict_ids: [], created_at: '2026-01-01T09:00:00Z', severity: 'critical' };
const at = (s: number) => Date.parse('2026-01-01T09:00:00Z') + s * 1000;

describe('incidents', () => {
  it('titles with the place', () => {
    expect(titleOf({ ...base, address_text: 'Saddar' })).toBe('Fire, Saddar');
    expect(titleOf(base)).toBe('Fire');
  });
  it('prefers the server priority and clamps it', () => {
    expect(priorityOf({ ...base, priority: 140 })).toBe(100);
    expect(priorityOf({ ...base, priority: 42 })).toBe(42);
  });
  it('ranks critical above low when priority is derived', () => {
    expect(priorityOf({ ...base, severity: 'critical', credibility: 80 }) > priorityOf({ ...base, severity: 'low', credibility: 80 })).toBe(true);
  });
  it('uses a severity deadline when none is given', () => {
    expect(deadlineMs(base) - at(0)).toBe(240000);
    expect(deadlineMs({ ...base, deadline_at: '2026-01-01T09:10:00Z' })).toBe(at(600));
  });
  it('counts down the remaining fraction', () => {
    expect(remainingFraction(base, at(0))).toBe(1);
    expect(remainingFraction(base, at(120))).toBe(0.5);
    expect(remainingFraction(base, at(999))).toBe(0);
  });
  it('is urgent under 20 percent, only while undispatched', () => {
    expect(isUrgent(base, at(100))).toBe(false);
    expect(isUrgent(base, at(200))).toBe(true);
    expect(isUrgent({ ...base, status: 'dispatched' }, at(200))).toBe(false);
  });
  it('sorts by priority then age and hides closed ones', () => {
    const list = [
      { ...base, id: 'low', severity: 'low' as const, priority: 10 },
      { ...base, id: 'hi', priority: 90 },
      { ...base, id: 'done', status: 'resolved' as const, priority: 99 },
      { ...base, id: 'older', priority: 90, created_at: '2026-01-01T08:59:00Z' },
    ];
    expect(sortQueue(list).map((i) => i.id)).toEqual(['older', 'hi', 'low']);
  });
  it('builds need chips and fills them from assigned units', () => {
    const chips = needChips({ ...base, severity: 'critical' }, ['fire_truck', 'ambulance']);
    expect(chips.length).toBe(4);
    expect(chips[0]).toEqual({ unit: 'fire_truck', filled: true, primary: true });
    expect(chips.filter((c) => c.filled).length).toBe(2);
    expect(needChips({ ...base, type: 'medical', severity: 'low' }, []).length).toBe(1);
  });
});
