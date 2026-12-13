import { useMemo } from 'react';
import type maplibregl from 'maplibre-gl';
import { useGeoJsonLayer } from '../console/map/useGeoJsonLayer';
import { closuresToGeoJson, useClosureStore } from './closures';

/** Red circles on the map where a flood has closed the roads. Simulated. */
export function useClosureLayer(map: maplibregl.Map | null, enabled: boolean): void {
  const list = useClosureStore((s) => s.closures);
  const data = useMemo(() => closuresToGeoJson(enabled ? list : []), [list, enabled]);
  useGeoJsonLayer(map, 'ops-closures', data, [
    { id: 'ops-closures-fill', type: 'fill', paint: { 'fill-color': '#ef4444', 'fill-opacity': 0.18 } },
    { id: 'ops-closures-line', type: 'line', paint: { 'line-color': '#f87171', 'line-width': 2, 'line-dasharray': [2, 2] } },
  ]);
}
