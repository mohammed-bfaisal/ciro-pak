import { useMemo } from 'react';
import type maplibregl from 'maplibre-gl';
import { type ErLevel, type Hospital } from '../hospitals';
import { liveEr, useBedStore } from '../../realism/hospitalBeds';
import { useMapPickStore } from '../mapPickStore';
import { useDomMarkers, type MarkerSpec } from './useDomMarkers';

const LEVEL: Record<ErLevel, string> = {
  open: 'border-emerald-400/70 bg-emerald-950/90 text-emerald-200',
  busy: 'border-amber-400/70 bg-amber-950/90 text-amber-200',
  full: 'border-red-400/70 bg-red-950/90 text-red-200',
};

/** A small badge per hospital with its simulated open ER beds, which fall as ambulances are sent. */
export function useHospitalMarkers(map: maplibregl.Map | null, hospitals: Hospital[], enabled: boolean): void {
  const picked = useMapPickStore((s) => s.pick);
  const selectedId = picked?.kind === 'hospital' ? picked.id : null;
  const taken = useBedStore((s) => s.taken);
  const specs = useMemo<MarkerSpec[]>(() => hospitals.map((h) => {
    const st = liveEr(h, taken);
    return {
      id: h.id, lng: h.lon, lat: h.lat,
      make: () => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 font-mono text-[11px] font-bold shadow-lg hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 ${LEVEL[st.level]}${selectedId === h.id ? ' ring-2 ring-sky-300' : ''}`;
        el.setAttribute('aria-label', `${h.name}, ${st.open} of ${st.total} ER beds open, simulated`);
        el.title = `${h.name}, ER beds ${st.open} of ${st.total} (simulated)`;
        el.textContent = `H ${st.open}`;
        el.addEventListener('click', (ev) => { ev.stopPropagation(); useMapPickStore.getState().setPick({ kind: 'hospital', id: h.id }); });
        return el;
      },
    };
  }), [hospitals, selectedId, taken]);
  useDomMarkers(map, specs, enabled);
}
