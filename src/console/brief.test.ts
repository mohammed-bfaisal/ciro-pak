import { describe, expect, it } from 'vitest';
import { pressure, ruleBrief, type Snapshot } from './brief';

const s: Snapshot = { open: 2, critical: 1, waiting: 1, busy: 9, fleet: 24, unmet: 2, required: 5, meanPriority: 62.3, top: 'Flood, Lyari' };

describe('brief', () => {
  it('pressure matches the appendix example', () => expect(pressure(s)).toBe(46.2));
  it('writes three sentences', () => expect(ruleBrief(s).length).toBe(3));
  it('handles an empty city', () => expect(ruleBrief({ ...s, open: 0, critical: 0, waiting: 0, top: '' })[0]).toBe('Nothing is open right now.'));
  it('singular incident wording', () => expect(ruleBrief({ ...s, open: 1 })[0]).toBe('1 incident open, 1 critical.'));
});
