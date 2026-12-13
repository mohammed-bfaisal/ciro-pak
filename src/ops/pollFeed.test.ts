import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPollFeed } from './pollFeed';
import type { OpsEvent } from './types';

const ev = (seq: number) => ({ seq, at: 't', type: 'x' }) as unknown as OpsEvent;

describe('poll feed', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('opens on the first answer, delivers events and keeps asking from the last sequence', async () => {
    let since = -1;
    const fetchEvents = vi.fn(async (s: number) => (s < 1 ? [ev(s + 1)] : []));
    const onOpen = vi.fn();
    const got: number[] = [];
    const feed = createPollFeed({
      fetchEvents, getSince: () => since, onOpen, onFail: vi.fn(), intervalMs: 1000,
      onEvents: (es) => es.forEach((e) => { got.push(e.seq); since = e.seq; }),
    });
    feed.start();
    await vi.advanceTimersByTimeAsync(2500);
    feed.stop();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(got).toEqual([0, 1]);
    expect(fetchEvents).toHaveBeenCalledWith(-1);
  });

  it('reports a failure once, then reconnects on the next good answer', async () => {
    let ok = false;
    const onOpen = vi.fn();
    const onFail = vi.fn();
    const feed = createPollFeed({
      fetchEvents: async () => { if (!ok) throw new Error('down'); return []; },
      getSince: () => -1, onOpen, onFail, onEvents: vi.fn(), intervalMs: 1000,
    });
    feed.start();
    await vi.advanceTimersByTimeAsync(3500);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    ok = true;
    await vi.advanceTimersByTimeAsync(1500);
    feed.stop();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('stops asking after stop', async () => {
    const fetchEvents = vi.fn(async () => []);
    const feed = createPollFeed({ fetchEvents, getSince: () => -1, onOpen: vi.fn(), onFail: vi.fn(), onEvents: vi.fn(), intervalMs: 500 });
    feed.start();
    await vi.advanceTimersByTimeAsync(1200);
    feed.stop();
    const n = fetchEvents.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchEvents.mock.calls.length).toBe(n);
  });
});
