import { create } from 'zustand';
import type { OpsEvent } from './types';
import { initialOpsState, opsReducer, type OpsState } from './reducer';

interface OpsStore extends OpsState {
  apply: (ev: OpsEvent) => void;
  applyMany: (events: OpsEvent[]) => void;
  reset: () => void;
}

export const useOpsStore = create<OpsStore>((set) => ({
  ...initialOpsState,
  apply: (ev) => set((s) => opsReducer(s, ev)),
  applyMany: (events) => set((s) => events.reduce<OpsState>(opsReducer, s)),
  reset: () => set({ ...initialOpsState }),
}));
