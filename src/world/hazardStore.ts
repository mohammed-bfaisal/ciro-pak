// Real hazard data for the console city, from the backend feed. A demo storm can replace it, always labelled simulated.
import { create } from 'zustand';
import { apiUrl, getConfiguredApiBaseUrl } from '../api/client';

export interface HazardHour { t: string; mm: number; temp: number | null }
export interface HazardQuake { mag: number; place: string; time: string; lat: number; lon: number }
export interface HazardAlert { kind: 'flood' | 'heat' | 'quake'; level: string; text: string; simulated?: boolean }
export interface HazardData {
  source: string;
  fetched_at: string;
  now: { temp?: number | null; mm?: number | null; time?: string };
  forecast: HazardHour[];
  quakes: HazardQuake[];
  alerts: HazardAlert[];
  errors: Record<string, string>;
}
export interface RainDay { date: string; total_mm: number; peak_mm_h: number; peak_at: string | null; hourly: HazardHour[] }

/** A made up storm, 24 hours with a peak of 12 mm an hour three hours from now. Only used when the operator asks for it. */
export function stormHours(start: Date = new Date()): HazardHour[] {
  const shape = [0.4, 2, 6, 12, 9, 5, 2.5, 1, 0.5, 0, 0, 0];
  return Array.from({ length: 24 }, (_, i) => {
    const t = new Date(start.getTime() + i * 3600_000);
    return { t: t.toISOString().slice(0, 13) + ':00', mm: shape[i] ?? 0, temp: 27 };
  });
}

export function stormAlert(hours: HazardHour[]): HazardAlert {
  const peak = hours.reduce((a, h) => (h.mm > a.mm ? h : a), hours[0]);
  const total = hours.reduce((s, h) => s + h.mm, 0);
  return { kind: 'flood', level: 'warning', simulated: true, text: `Simulated flood warning. Up to ${peak.mm.toFixed(1)} mm an hour around ${peak.t.slice(-5)}, ${total.toFixed(0)} mm over 24 hours.` };
}

interface HazardState {
  data: HazardData | null;
  loading: boolean;
  error: string | null;
  demoStorm: boolean;
  rainDay: RainDay | null;
  rainError: string | null;
  load: (lat: number, lon: number) => Promise<void>;
  loadRainDay: (day: string, lat: number, lon: number) => Promise<void>;
  setDemoStorm: (on: boolean) => void;
}

export const useHazardStore = create<HazardState>((set) => ({
  data: null,
  loading: false,
  error: null,
  demoStorm: false,
  rainDay: null,
  rainError: null,
  load: async (lat, lon) => {
    const base = getConfiguredApiBaseUrl();
    if (!base) { set({ error: 'No backend configured' }); return; }
    set({ loading: true });
    try {
      const res = await fetch(apiUrl(`/api/hazards?lat=${lat}&lon=${lon}`, base));
      if (!res.ok) throw new Error(`backend ${res.status}`);
      set({ data: (await res.json()) as HazardData, loading: false, error: null });
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : 'unreachable' });
    }
  },
  loadRainDay: async (day, lat, lon) => {
    const base = getConfiguredApiBaseUrl();
    if (!base) { set({ rainError: 'No backend configured' }); return; }
    try {
      const res = await fetch(apiUrl(`/api/hazards/rain?date=${day}&lat=${lat}&lon=${lon}`, base));
      if (!res.ok) throw new Error(`backend ${res.status}`);
      set({ rainDay: (await res.json()) as RainDay, rainError: null });
    } catch (e) {
      set({ rainDay: null, rainError: e instanceof Error ? e.message : 'unreachable' });
    }
  },
  setDemoStorm: (demoStorm) => set({ demoStorm }),
}));

/** What the console shows. The demo storm replaces the real forecast and adds a simulated alert. */
export function effectiveHazards(data: HazardData | null, demoStorm: boolean): { hours: HazardHour[]; alerts: HazardAlert[] } {
  if (demoStorm) {
    const hours = stormHours();
    return { hours, alerts: [stormAlert(hours), ...(data?.alerts.filter((a) => a.kind !== 'flood') ?? [])] };
  }
  return { hours: data?.forecast ?? [], alerts: data?.alerts ?? [] };
}
