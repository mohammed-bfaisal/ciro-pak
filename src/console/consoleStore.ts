import { create } from 'zustand';

export type PanelTab = 'overview' | 'camera' | 'units' | 'log';

interface ConsoleState {
  soundOn: boolean;
  selectedIncidentId: string | null;
  selectedUnitId: string | null;
  panelTab: PanelTab;
  briefOpen: boolean;
  toggleSound: () => void;
  selectIncident: (id: string | null) => void;
  selectUnit: (id: string | null) => void;
  setPanelTab: (t: PanelTab) => void;
  toggleBrief: () => void;
  clearSelection: () => void;
}

export const useConsoleStore = create<ConsoleState>((set) => ({
  soundOn: true,
  selectedIncidentId: null,
  selectedUnitId: null,
  panelTab: 'overview',
  briefOpen: true,
  toggleSound: () => set((s) => ({ soundOn: !s.soundOn })),
  // Selecting an incident clears a unit selection and the other way round, so one thing is selected at a time.
  selectIncident: (id) => set({ selectedIncidentId: id, selectedUnitId: null, panelTab: 'overview' }),
  selectUnit: (id) => set({ selectedUnitId: id, selectedIncidentId: null }),
  setPanelTab: (panelTab) => set({ panelTab }),
  toggleBrief: () => set((s) => ({ briefOpen: !s.briefOpen })),
  clearSelection: () => set({ selectedIncidentId: null, selectedUnitId: null }),
}));
