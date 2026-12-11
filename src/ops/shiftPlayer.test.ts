import { describe, expect, it } from 'vitest';
import { createShiftPlayer, OFFLINE_SHIFT, type ShiftFile } from './shiftPlayer';
import { initialOpsState, opsReducer } from './reducer';
import type { OpsEvent } from './types';

// A hand-driven clock so the tests need no real timers.
function fakeClock() {
  let wall = 0;
  const pending: Array<{ id: number; at: number; fn: () => void }> = [];
  let nextId = 1;
  return {
    now: () => wall,
    scheduler: {
      setTimeout: (fn: () => void, ms: number) => { const id = nextId++; pending.push({ id, at: wall + ms, fn }); return id; },
      clearTimeout: (id: unknown) => { const i = pending.findIndex((p) => p.id === id); if (i >= 0) pending.splice(i, 1); },
    },
    advance(ms: number) {
      const end = wall + ms;
      for (;;) {
        pending.sort((a, b) => a.at - b.at);
        const next = pending[0];
        if (!next || next.at > end) break;
        pending.shift();
        wall = next.at;
        next.fn();
      }
      wall = end;
    },
  };
}

const ev = (seq: number): OpsEvent => ({ seq, at: '2026-01-01T09:00:00Z', type: 'pressure.updated', value: seq, trend: 0 });
const shift: ShiftFile = { name: 'x', label: 'x', duration_s: 10, events: [{ t: 0, event: ev(0) }, { t: 2, event: ev(1) }, { t: 10, event: ev(2) }] };

describe('createShiftPlayer', () => {
  it('delivers events at their shift time', () => {
    const c = fakeClock(); const got: number[] = [];
    const p = createShiftPlayer(shift, (e) => got.push(e.seq), { scheduler: c.scheduler, now: c.now });
    p.start();
    c.advance(100); expect(got).toEqual([0]);
    c.advance(1900); expect(got).toEqual([0, 1]);
    c.advance(8000); expect(got).toEqual([0, 1, 2]);
    expect(p.playing).toBe(false);
  });
  it('runs faster at 4x', () => {
    const c = fakeClock(); const got: number[] = [];
    createShiftPlayer(shift, (e) => got.push(e.seq), { speed: 4, scheduler: c.scheduler, now: c.now }).start();
    c.advance(2500); expect(got).toEqual([0, 1, 2]);
  });
  it('stop pauses and start resumes without replaying', () => {
    const c = fakeClock(); const got: number[] = [];
    const p = createShiftPlayer(shift, (e) => got.push(e.seq), { scheduler: c.scheduler, now: c.now });
    p.start(); c.advance(2000); p.stop();
    c.advance(60000); expect(got).toEqual([0, 1]);
    p.start(); c.advance(8000); expect(got).toEqual([0, 1, 2]);
  });
  it('changing speed keeps the shift clock', () => {
    const c = fakeClock(); const got: number[] = [];
    const p = createShiftPlayer(shift, (e) => got.push(e.seq), { scheduler: c.scheduler, now: c.now });
    p.start(); c.advance(1000); p.setSpeed(8); c.advance(1000);
    expect(got).toEqual([0, 1]);
  });
  it('calls onEnd once', () => {
    const c = fakeClock(); let ended = 0;
    createShiftPlayer(shift, () => {}, { onEnd: () => { ended += 1; }, scheduler: c.scheduler, now: c.now }).start();
    c.advance(20000); expect(ended).toBe(1);
  });
});

describe('bundled offline shift', () => {
  it('has contiguous sequence numbers and non decreasing times', () => {
    const evs = OFFLINE_SHIFT.events;
    evs.forEach((e, i) => expect(e.event.seq).toBe(i));
    for (let i = 1; i < evs.length; i += 1) expect(evs[i].t >= evs[i - 1].t).toBe(true);
  });
  it('reduces to a finished shift with two incidents and no gap', () => {
    const s = OFFLINE_SHIFT.events.reduce((st, e) => opsReducer(st, e.event), initialOpsState);
    expect(s.gap).toBe(false);
    expect(Object.keys(s.incidents).sort()).toEqual(['i1', 'i2']);
    expect(s.report?.incidents_total).toBe(2);
    expect(s.incidents.i2.signal_ids).toEqual(['c2', 'c3']);
  });
});
