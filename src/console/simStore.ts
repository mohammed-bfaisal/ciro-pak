import { create } from 'zustand';

export type SimStage = 'call' | 'located' | 'cctv' | 'flagged' | 'dispatched' | 'arrived';

export interface SimFlag { id: number; label: string; kmh: number; limit: number }
export interface SimRoute {
  assignmentId: string;
  unitId: string;
  callsign: string;
  coords: [number, number][];
  distanceM: number;
  etaS: number;
  speedMps: number;
  /** How many times faster than real time the demo plays the drive. */
  compress: number;
  provider: 'osrm' | 'google' | 'estimate';
}
export interface SimSpeeder { lat: number; lon: number; bearing: number; kmh: number }

export interface SimActive { incidentId: string; scenarioId: string; place: string; lat: number; lon: number; stage: SimStage }

interface SimState {
  autoMode: 'off' | 'rules' | 'agents';
  plans: Record<string, { incidentId: string; mode: string; log: string[]; unmet: string[]; picks: { callsign: string; type: string; why: string }[];
    trace?: { kind: string; text: string; why?: string; agent?: string }[]; summary?: string; flags?: string[]; engine?: string }>;
  menuOpen: boolean;
  active: SimActive | null;
  focus: { lat: number; lon: number; n: number } | null;
  flag: SimFlag | null;
  fit: { coords: [number, number][]; n: number } | null;
  route: SimRoute | null;
  speeder: SimSpeeder | null;
  audio: 'none' | 'recording' | 'synthetic voice';
  setMenu: (v: boolean) => void;
  set: (p: Partial<SimState>) => void;
  reset: () => void;
}

export const useSimStore = create<SimState>((set) => ({
  autoMode: 'agents',
  plans: {},
  menuOpen: false,
  active: null,
  focus: null,
  flag: null,
  fit: null,
  route: null,
  speeder: null,
  audio: 'none',
  setMenu: (menuOpen) => set({ menuOpen }),
  set: (p) => set(p),
  reset: () => set({ active: null, flag: null, route: null, speeder: null }),
}));
