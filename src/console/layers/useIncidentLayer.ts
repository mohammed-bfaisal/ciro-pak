import { useMemo } from 'react';
import type maplibregl from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import type { Incident } from '../../ops/types';
import { INCIDENT_COLORS, SEVERITY_RADIUS } from '../theme';
import { useGeoJsonLayer } from '../map/useGeoJsonLayer';

export const INCIDENT_SOURCE = 'ops-incidents';
export const INCIDENT_LAYER = 'ops-incidents-dot';

/** Incidents that are still open and have a place on the map. */
export function incidentsToGeoJson(incidents: Incident[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: incidents
      .filter((i) => i.location && i.status !== 'resolved' && i.status !== 'dismissed')
      .map((i) => ({
        type: 'Feature' as const,
        id: undefined,
        properties: {
          id: i.id,
          type: i.type,
          severity: i.severity ?? 'medium',
          color: INCIDENT_COLORS[i.type] ?? INCIDENT_COLORS.unknown,
          radius: SEVERITY_RADIUS[i.severity ?? 'medium'] ?? 9,
        },
        geometry: { type: 'Point' as const, coordinates: [i.location!.lon, i.location!.lat] },
      })),
  };
}

export function useIncidentLayer(map: maplibregl.Map | null, incidents: Incident[]): void {
  const data = useMemo(() => incidentsToGeoJson(incidents), [incidents]);
  useGeoJsonLayer(map, INCIDENT_SOURCE, data, [
    {
      id: `${INCIDENT_LAYER}-halo`,
      type: 'circle',
      paint: { 'circle-radius': ['+', ['get', 'radius'], 8], 'circle-color': ['get', 'color'], 'circle-opacity': 0.18, 'circle-blur': 0.6 },
    },
    {
      id: INCIDENT_LAYER,
      type: 'circle',
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#080808',
        'circle-stroke-width': 2,
      },
    },
  ]);
}
