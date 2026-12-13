import { beforeEach, describe as d, expect, it } from 'vitest';
import { clearJournal, describe, getEntries, record, replayTo, toCsv } from './journal';

const call = (id: string) => ({ type: 'call.received', call: { id, from: 'x' } });
beforeEach(() => clearJournal());

d('journal', () => {
  it('replays only what happened by a given time', () => {
    record('apply', { ...call('a'), seq: 0, at: '2026-12-13T00:00:00Z' }, 1000);
    record('apply', { ...call('b'), seq: 1, at: '2026-12-13T00:00:05Z' }, 2000);
    expect(Object.keys(replayTo(getEntries(), 1500).calls)).toEqual(['a']);
    expect(Object.keys(replayTo(getEntries(), 2500).calls)).toEqual(['a', 'b']);
    expect(Object.keys(replayTo(getEntries(), 500).calls)).toEqual([]);
  });
  it('keeps the cursor still for local events', () => {
    record('apply', { ...call('a'), seq: 0, at: '2026-12-13T00:00:00Z' }, 1000);
    record('local', call('b'), 2000);
    const s = replayTo(getEntries(), 3000);
    expect(s.lastSeq).toBe(0);
    expect(Object.keys(s.calls)).toEqual(['a', 'b']);
  });
  it('a reset empties the state', () => {
    record('apply', { ...call('a'), seq: 0, at: '2026-12-13T00:00:00Z' }, 1000);
    record('reset', undefined, 2000);
    expect(replayTo(getEntries(), 3000).calls).toEqual({});
  });
  it('writes a csv with one row per entry and escapes quotes', () => {
    record('local', { type: 'x', text: 'say "hi"' }, 1000);
    const csv = toCsv(getEntries());
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('say ""hi""');
    expect(describe(getEntries()[0])).toBe('say "hi"');
  });
});
