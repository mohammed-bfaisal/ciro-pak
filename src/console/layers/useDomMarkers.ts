import { useEffect } from 'react';
import maplibregl from 'maplibre-gl';

export interface MarkerSpec { id: string; lng: number; lat: number; make: () => HTMLElement }

/** Adds one DOM marker per spec and removes them on cleanup. Pass a memoised `specs` array. */
export function useDomMarkers(map: maplibregl.Map | null, specs: MarkerSpec[], enabled = true): void {
  useEffect(() => {
    if (!map || !enabled) return;
    const markers = specs.map((s) => new maplibregl.Marker({ element: s.make(), anchor: 'center' }).setLngLat([s.lng, s.lat]).addTo(map));
    return () => { for (const m of markers) m.remove(); };
  }, [map, specs, enabled]);
}
