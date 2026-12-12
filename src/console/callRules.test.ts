import { describe, expect, it } from 'vitest';
import { confidenceTone, fieldRows, liveCall, maskNumber, visibleText } from './callRules';
import type { Incident } from '../ops/types';

const stub = (id: string, t: string) => ({ stub: { id, started_at: t, from_masked: '0300 *** 1234' }, partial: '' });

describe('call card', () => {
  it('picks the newest call inside the window', () => {
    const calls = { a: stub('a', '2026-01-01T09:00:00Z'), b: stub('b', '2026-01-01T09:00:10Z') };
    expect(liveCall(calls, '2026-01-01T09:00:15Z')?.id).toBe('b');
    expect(liveCall(calls, '2026-01-01T09:01:00Z')).toBe(null);
    expect(liveCall(calls, null)).toBe(null);
  });
  it('masks to the last three digits', () => {
    expect(maskNumber('0321 *** 9082')).toBe('*** *** 082');
    expect(maskNumber(undefined)).toBe('Unknown caller');
  });
  it('shows partials as they are and reveals a final word by word', () => {
    const base = { id: 'a', started_at: 'x', partial: 'one two' };
    expect(visibleText(base, 0)).toBe('one two');
    const fin = { ...base, partial: '', final: { text: 'one two three four five', lang: 'en' } };
    expect(visibleText(fin, 0)).toBe('');
    expect(visibleText(fin, 600)).toBe('one two three four');
    expect(visibleText(fin, 5000)).toBe('one two three four five');
  });
  it('always returns four rows and leaves missing ones empty', () => {
    const inc = { extracted: { type: { value: 'Fire', confidence: 0.9 } } } as unknown as Incident;
    const rows = fieldRows(inc);
    expect(rows.map((r) => r.key)).toEqual(['type', 'location', 'injured', 'hazards']);
    expect(rows[0].value).toBe('Fire');
    expect(rows[1].value).toBe(null);
    expect(fieldRows(undefined).every((r) => r.value === null)).toBe(true);
  });
  it('tones confidence', () => {
    expect([confidenceTone(null), confidenceTone(0.4), confidenceTone(0.8)]).toEqual(['unknown', 'low', 'ok']);
  });
});
