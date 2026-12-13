import { create } from 'zustand';
import type { OpsEvent } from './types';
import { isViewing, record } from '../time/journal';
import { initialOpsState, opsReducer, type OpsState } from './reducer';

interface OpsStore extends OpsState {
  apply: (ev: OpsEvent) => void;
  applyMany: (events: OpsEvent[]) => void;
  /** Optimistic local event. Does not advance lastSeq, so the real stream is never blocked. */
  applyLocal: (body: Record<string, unknown> & { type: string }) => void;
  reset: () => void;
}

export const useOpsStore = create<OpsStore>((set) => ({
  ...initialOpsState,
  apply: (ev) => {
    record('apply', ev as unknown as Record<string, unknown>);
    set((s) => (isViewing() ? s : opsReducer(s, ev)));
  },
  applyMany: (events) => {
    for (const ev of events) record('apply', ev as unknown as Record<string, unknown>);
    set((s) => (isViewing() ? s : events.reduce<OpsState>(opsReducer, s)));
  },
  applyLocal: (body) => {
    record('local', body);
    set((s) => {
      if (isViewing()) return s;
      const ev = { ...body, seq: s.lastSeq + 1, at: s.lastAt ?? new Date().toISOString() } as unknown as OpsEvent;
      const next = opsReducer(s, ev);
      return { ...next, lastSeq: s.lastSeq, gap: s.gap };
    });
  },
  reset: () => {
    record('reset');
    if (!isViewing()) set({ ...initialOpsState });
  },
}));
