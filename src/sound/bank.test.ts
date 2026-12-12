import { describe, expect, it } from 'vitest';
import { RECIPES, recipeLength, play, type SoundName } from './bank';

describe('sound bank', () => {
  it('keeps every sound under 600 ms except the 1 s alarm', () => {
    (Object.keys(RECIPES) as SoundName[]).forEach((n) => {
      const len = recipeLength(RECIPES[n]);
      if (n === 'alarm') expect(len <= 1.0).toBe(true);
      else expect(len < 0.6).toBe(true);
    });
  });
  it('plays nothing when muted', () => {
    expect(play('dispatch', { muted: true })).toBe(false);
  });
});
