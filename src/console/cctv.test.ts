import { describe, expect, it } from 'vitest';
import { FLAG_FRAMES, flaggedVehicle, frameAt, nextStreaks, overLimit, type Timeline, type TimelineFrame } from './cctv';

const mk = (t: number, kmh: number[]): TimelineFrame => ({ t, boxes: kmh.map((k, i) => ({ id: i + 1, label: 'car', box: [0, 0, 10, 10], kmh: k })) });
const tl: Timeline = { source: 'simulated', label: 'x', width: 640, height: 360, limit_kmh: 80, metres_per_px: 0.1, frames: [mk(0, [50]), mk(0.1, [50]), mk(0.2, [50])] };

describe('cctv helpers', () => {
  it('finds the frame at a time', () => {
    expect(frameAt(tl, 0.15)?.t).toBe(0.1);
    expect(frameAt(tl, -1)).toBe(null);
    expect(frameAt(tl, 5)).toBe(null);
  });
  it('lists vehicles over the limit', () => {
    expect(overLimit(mk(0, [50, 118, 79]), 80).length).toBe(1);
  });
  it('flags only after enough frames in a row, and the fastest wins', () => {
    let s: Record<number, number> = {};
    const f = mk(0, [90, 118]);
    for (let i = 0; i < FLAG_FRAMES - 1; i += 1) s = nextStreaks(s, f, 80);
    expect(flaggedVehicle(s, f)).toBe(null);
    s = nextStreaks(s, f, 80);
    expect(flaggedVehicle(s, f)?.id).toBe(2);
  });
  it('a slow frame resets the streak', () => {
    let s = nextStreaks({}, mk(0, [118]), 80);
    s = nextStreaks(s, mk(0.1, [40]), 80);
    expect(s[1]).toBe(undefined);
  });
});
