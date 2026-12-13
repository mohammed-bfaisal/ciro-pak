import { describe, expect, it } from 'vitest';
import { clampDay, gibsTileUrl, isoDay, latestDay, satLayer } from './satellite';

const NOW = new Date('2026-12-13T08:00:00Z');

describe('satellite', () => {
  it('puts the row before the column in the GIBS tile path', () => {
    const url = gibsTileUrl(satLayer('truecolor'), '2026-12-12');
    expect(url).toContain('/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/2026-12-12/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpeg');
  });
  it('counts days back from now in UTC', () => {
    expect(isoDay(0, NOW)).toBe('2026-12-13');
    expect(isoDay(-1, NOW)).toBe('2026-12-12');
    expect(isoDay(-14, NOW)).toBe('2026-11-29');
  });
  it('clamps a future day to yesterday and a very old day to the start of VIIRS', () => {
    expect(clampDay('2026-12-20', NOW)).toBe('2026-12-12');
    expect(clampDay('2001-01-01', NOW)).toBe('2012-03-01');
    expect(clampDay('2022-08-26', NOW)).toBe('2022-08-26');
  });
  it('falls back to yesterday for junk input', () => {
    expect(clampDay('soon', NOW)).toBe('2026-12-12');
  });
  it('finds the newest day that has an image, even weeks back', async () => {
    const has = (url: string) => Promise.resolve(url.includes('/2026-11-02/') || url.includes('/2026-11-01/'));
    expect(await latestDay(satLayer('truecolor'), has, NOW)).toBe('2026-11-02');
  });
  it('gives null when nothing is found', async () => {
    expect(await latestDay(satLayer('truecolor'), () => Promise.resolve(false), NOW, 12)).toBeNull();
  });
});
