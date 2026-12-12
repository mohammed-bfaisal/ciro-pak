import { describe, expect, it } from 'vitest';
import { distanceM } from './units/geometry';
import { formatEta, formatKm, lengthM, offsetPoint, remainingCoords } from './routes';

const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b) <= tol).toBe(true);

describe('routes', () => {
  const line: [number, number][] = [[67.0, 24.8], [67.01, 24.8], [67.02, 24.8]];
  it('keeps only the part ahead of the unit', () => {
    const rest = remainingCoords(line, [67.012, 24.8]);
    expect(rest.length).toBe(2);
    near(lengthM(rest), distanceM([67.012, 24.8], [67.02, 24.8]), 1);
  });
  it('offsets a point by the asked distance', () => {
    const p = offsetPoint({ lat: 24.8, lon: 67.0 }, 70, 450);
    near(distanceM([67.0, 24.8], [p.lon, p.lat]), 450, 5);
  });
  it('formats distance and time', () => {
    expect(formatKm(420)).toBe('420 m');
    expect(formatKm(4210)).toBe('4.2 km');
    expect(formatEta(40)).toBe('40 s');
    expect(formatEta(300)).toBe('5 min');
  });
});
