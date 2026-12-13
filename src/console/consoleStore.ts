import { create } from 'zustand';
import { hasSoundPref, loadSoundPref, saveSoundPref } from '../sound/bank';

export type DrawerName = 'trace' | 'settings' | 'options' | 'system' | 'world' | 'log' | null;
export type PanelTab = 'overview' | 'camera' | 'units' | 'log';

interface ConsoleState {
  soundOn: boolean;
  selectedIncidentId: string | null;
  selectedUnitId: string | null;
  panelTab: PanelTab;
  briefOpen: boolean;
  notice: string | null;
  drawer: DrawerName;
  openDrawer: (d: DrawerName) => void;
  setNotice: (n: string | null) => void;
  toggleSound: () => void;
  selectIncident: (id: string | null) => void;
  selectUnit: (id: string | null) => void;
  setPanelTab: (t: PanelTab) => void;
  toggleBrief: () => void;
  clearSelection: () => void;
}

export const useConsoleStore = create<ConsoleState>((set) => ({
  soundOn: hasSoundPref() ? loadSoundPref(undefined) : true,
  selectedIncidentId: null,
  selectedUnitId: null,
  panelTab: 'overview',
  briefOpen: true,
  notice: null,
  drawer: null,
  openDrawer: (drawer) => set({ drawer }),
  setNotice: (notice) => set({ notice }),
  toggleSound: () => set((s) => { saveSoundPref(!s.soundOn); return { soundOn: !s.soundOn }; }),
  // A unit pick and an incident pick can coexist. Click a unit, then an incident, assigns it.
  selectIncident: (id) => set({ selectedIncidentId: id, panelTab: 'overview' }),
  selectUnit: (id) => set({ selectedUnitId: id }),
  setPanelTab: (panelTab) => set({ panelTab }),
  toggleBrief: () => set((s) => ({ briefOpen: !s.briefOpen })),
  clearSelection: () => set({ selectedIncidentId: null, selectedUnitId: null }),
}));
