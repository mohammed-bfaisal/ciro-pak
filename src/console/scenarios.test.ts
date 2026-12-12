import { describe, expect, it } from 'vitest';
import { SCENARIOS, partials, pickPlace, scenarioById } from './scenarios';

describe('scenarios', () => {
  it('has the speeding flow with cctv', () => {
    expect(scenarioById('speeding')?.cctv).toBe(true);
    expect(SCENARIOS.length >= 6).toBe(true);
  });
  it('every scenario has a place in both cities', () => {
    for (const s of SCENARIOS) {
      expect(s.places.karachi.length > 0).toBe(true);
      expect((s.places.islamabad ?? []).length > 0).toBe(true);
    }
  });
  it('cycles places so clicks make different incidents', () => {
    const s = scenarioById('fire')!;
    expect(pickPlace(s, 'karachi', 0).name === pickPlace(s, 'karachi', 1).name).toBe(false);
  });
  it('partials grow and stay shorter than the full text', () => {
    const p = partials('one two three four five six seven eight', 4);
    expect(p.length).toBe(4);
    expect(p[0].length < p[3].length).toBe(true);
    expect(p[3].length < 'one two three four five six seven eight'.length).toBe(true);
  });
});
