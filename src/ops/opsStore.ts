import { create } from 'zustand';
import type { OpsEvent } from './types';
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
  apply: (ev) => set((s) => opsReducer(s, ev)),
  applyMany: (events) => set((s) => events.reduce<OpsState>(opsReducer, s)),
  applyLocal: (body) =>
    set((s) => {
      const ev = { ...body, seq: s.lastSeq + 1, at: s.lastAt ?? new Date().toISOString() } as unknown as OpsEvent;
      const next = opsReducer(s, ev);
      return { ...next, lastSeq: s.lastSeq, gap: s.gap };
    }),
  reset: () => set({ ...initialOpsState }),
}));
