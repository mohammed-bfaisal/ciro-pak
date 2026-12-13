// Living ER beds. The starting count is simulated and stable. Each ambulance that is sent takes a bed, and it frees after a while.
import { create } from 'zustand';
import { erStatus, type ErLevel, type ErStatus, type Hospital } from '../console/hospitals';
import { distanceM } from '../console/units/geometry';

export const BED_HOLD_MS = 150_000;

export interface Transport { assignmentId: string; unitId: string; to: string; divertedFrom?: string; at: number }

interface BedState {
  taken: Record<string, number>;
  transports: Transport[];
  admit: (hospitalId: string, t: Transport, holdMs?: number) => void;
  reset: () => void;
}

export const useBedStore = create<BedState>((set) => ({
  taken: {},
  transports: [],
  admit: (id, t, holdMs = BED_HOLD_MS) => {
    set((s) => ({ taken: { ...s.taken, [id]: (s.taken[id] ?? 0) + 1 }, transports: [...s.transports.slice(-19), t] }));
    setTimeout(() => set((s) => ({ taken: { ...s.taken, [id]: Math.max(0, (s.taken[id] ?? 0) - 1) } })), holdMs);
  },
  reset: () => set({ taken: {}, transports: [] }),
}));

function level(open: number, total: number): ErLevel {
  const share = open / total;
  return share <= 0.15 ? 'full' : share <= 0.4 ? 'busy' : 'open';
}

export function liveEr(h: Pick<Hospital, 'id'>, taken: Record<string, number>): ErStatus {
  const base = erStatus(h);
  const open = Math.max(0, base.open - (taken[h.id] ?? 0));
  return { open, total: base.total, level: level(open, base.total) };
}

/** The nearest hospital with a free bed. If the nearest one is full it says which one was skipped. */
export function chooseHospital(hospitals: Hospital[], lat: number, lon: number, taken: Record<string, number>): { chosen: Hospital; skipped: Hospital | null } | null {
  const sorted = hospitals.slice().sort((a, b) => distanceM([a.lon, a.lat], [lon, lat]) - distanceM([b.lon, b.lat], [lon, lat]));
  if (!sorted.length) return null;
  const free = sorted.find((h) => liveEr(h, taken).open > 0);
  if (!free) return { chosen: sorted[0], skipped: null };
  return { chosen: free, skipped: free === sorted[0] ? null : sorted[0] };
}
