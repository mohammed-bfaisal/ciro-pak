import { useMemo } from 'react';
import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { Incident } from '../../ops/types';
import { activeCameraIds, conePolygon, type Camera } from '../cameras';
import { useGeoJsonLayer } from '../map/useGeoJsonLayer';

export function camerasToGeoJson(cams: Camera[], active: Set<string>): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: cams.flatMap((c) => {
      const on = active.has(c.id) ? 1 : 0;
      return [
        { type: 'Feature' as const, properties: { id: c.id, on, kind: 'cone' }, geometry: { type: 'Polygon' as const, coordinates: [conePolygon(c)] } },
        { type: 'Feature' as const, properties: { id: c.id, on, kind: 'cam', label: c.kind === 'virtual' ? 'DEMO' : c.label }, geometry: { type: 'Point' as const, coordinates: [c.lon, c.lat] } },
      ];
    }),
  };
}

/** Camera dots and faint view cones. A camera glows when its cone covers an open incident. */
export function useCameraLayer(map: maplibregl.Map | null, cams: Camera[], incidents: Incident[], enabled = true): void {
  const data = useMemo(() => camerasToGeoJson(cams, activeCameraIds(cams, incidents)), [cams, incidents]);
  useGeoJsonLayer(map, 'ops-cameras', data, [
    {
      id: 'ops-cameras-cone',
      type: 'fill',
      filter: ['==', ['get', 'kind'], 'cone'],
      paint: { 'fill-color': '#60a5fa', 'fill-opacity': ['case', ['==', ['get', 'on'], 1], 0.22, 0.06] },
    },
    {
      id: 'ops-cameras-dot',
      type: 'circle',
      filter: ['==', ['get', 'kind'], 'cam'],
      paint: {
        'circle-radius': ['case', ['==', ['get', 'on'], 1], 6, 4],
        'circle-color': ['case', ['==', ['get', 'on'], 1], '#60a5fa', '#525252'],
        'circle-stroke-color': '#080808',
        'circle-stroke-width': 1.5,
      },
    },
  ] as unknown as Parameters<typeof useGeoJsonLayer>[3], { enabled });
}
