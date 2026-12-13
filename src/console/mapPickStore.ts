// What the operator picked on the map (a camera or a hospital), and which marker layers are shown.
import { create } from 'zustand';

export type MapPick = { kind: 'camera' | 'hospital'; id: string } | null;

interface MapPickState {
  pick: MapPick;
  showCameras: boolean;
  showHospitals: boolean;
  setPick: (p: MapPick) => void;
  toggleCameras: () => void;
  toggleHospitals: () => void;
}

export const useMapPickStore = create<MapPickState>((set) => ({
  pick: null,
  showCameras: true,
  showHospitals: true,
  setPick: (pick) => set({ pick }),
  toggleCameras: () => set((s) => ({ showCameras: !s.showCameras, pick: s.pick?.kind === 'camera' ? null : s.pick })),
  toggleHospitals: () => set((s) => ({ showHospitals: !s.showHospitals, pick: s.pick?.kind === 'hospital' ? null : s.pick })),
}));
