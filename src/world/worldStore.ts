import { create } from 'zustand';
import { clampDay, isoDay, type SatLayerId } from './satellite';

interface WorldState {
  satOn: boolean;
  layer: SatLayerId;
  day: string;
  alertDismissed: string | null;
  latest: Partial<Record<SatLayerId, string | null>>;
  setLatest: (l: SatLayerId, d: string | null) => void;
  setSatOn: (v: boolean) => void;
  setLayer: (l: SatLayerId) => void;
  setDay: (d: string) => void;
  dismissAlert: (key: string | null) => void;
}

export const useWorldStore = create<WorldState>((set) => ({
  satOn: false,
  layer: 'truecolor',
  day: isoDay(-1),
  alertDismissed: null,
  latest: {},
  setLatest: (l, d) => set((s) => ({ latest: { ...s.latest, [l]: d } })),
  setSatOn: (satOn) => set({ satOn }),
  setLayer: (layer) => set({ layer }),
  setDay: (d) => set({ day: clampDay(d) }),
  dismissAlert: (alertDismissed) => set({ alertDismissed }),
}));
