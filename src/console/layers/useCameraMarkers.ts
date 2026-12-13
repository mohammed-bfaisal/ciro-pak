import { useMemo } from 'react';
import type maplibregl from 'maplibre-gl';
import type { Camera } from '../cameras';
import { useMapPickStore } from '../mapPickStore';
import { useDomMarkers, type MarkerSpec } from './useDomMarkers';

const CAMERA_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>';

export function cameraMarkerClass(active: boolean, selected: boolean): string {
  const base = 'flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border text-sky-200 shadow-lg transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300';
  const tone = active ? 'border-amber-400 bg-amber-500/30 text-amber-200 ring-2 ring-amber-400/40' : 'border-sky-400/70 bg-[#0b1626]/90';
  return `${base} ${tone}${selected ? ' scale-125 ring-2 ring-sky-300' : ''}`;
}

/** A clickable camera icon on the map for each catalog camera. A click opens its card. */
export function useCameraMarkers(map: maplibregl.Map | null, cams: Camera[], active: Set<string>, enabled: boolean): void {
  const picked = useMapPickStore((s) => s.pick);
  const selectedId = picked?.kind === 'camera' ? picked.id : null;
  const specs = useMemo<MarkerSpec[]>(() => cams.map((c) => ({
    id: c.id, lng: c.lon, lat: c.lat,
    make: () => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = cameraMarkerClass(active.has(c.id), selectedId === c.id);
      el.setAttribute('aria-label', `Camera, ${c.label}`);
      el.title = c.label;
      el.innerHTML = CAMERA_SVG;
      el.addEventListener('click', (ev) => { ev.stopPropagation(); useMapPickStore.getState().setPick({ kind: 'camera', id: c.id }); });
      return el;
    },
  })), [cams, active, selectedId]);
  useDomMarkers(map, specs, enabled);
}
