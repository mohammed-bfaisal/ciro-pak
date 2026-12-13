import { describe, expect, it } from 'vitest';
import { formatClock, shiftSeconds, worstHealth } from './format';

describe('format', () => {
  it('formats the clock', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75)).toBe('1:15');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-5)).toBe('0:00');
  });
  it('computes shift seconds from event times', () => {
    expect(shiftSeconds('2026-01-01T09:00:00Z', '2026-01-01T09:01:30Z')).toBe(90);
    expect(shiftSeconds(undefined, null)).toBe(0);
  });
  it('picks the worst health', () => {
    expect(worstHealth({})).toBe('ok');
    expect(worstHealth({ a: 'ok', b: 'degraded' })).toBe('degraded');
    expect(worstHealth({ a: 'degraded', b: 'down' })).toBe('down');
  });
});

import { derivedPressure } from './format';
describe('derivedPressure', () => {
  it('adds open incidents by severity and caps at 100', () => {
    expect(derivedPressure([{ status: 'new', severity: 'high' }, { status: 'dispatched', severity: 'medium' }, { status: 'resolved', severity: 'critical' }])).toBe(28);
    expect(derivedPressure(Array.from({ length: 9 }, () => ({ status: 'new', severity: 'critical' })))).toBe(100);
  });
});
