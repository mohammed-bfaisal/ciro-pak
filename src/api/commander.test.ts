import { describe, expect, it } from 'vitest';
import { parseSse } from './commander';

describe('parseSse', () => {
  it('splits complete events and keeps the partial tail', () => {
    const { events, rest } = parseSse('data: {"type":"start"}\n\ndata: {"type":"thought","text":"hi"}\n\ndata: {"type":"fi');
    expect(events.map((e) => e.type)).toEqual(['start', 'thought']);
    expect(rest).toBe('data: {"type":"fi');
  });
  it('skips broken json', () => {
    expect(parseSse('data: {nope}\n\n').events).toEqual([]);
  });
});
