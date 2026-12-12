import { useEffect, useMemo, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { FeatureCollection, LineString } from 'geojson';
import type { Assignment, Incident, UnitDelta } from '../../ops/types';
import { URBAN_SPEED_MPS } from '../dispatch';
import { formatEta, formatKm, lengthM, midpoint, remainingCoords } from '../routes';
import { useSimStore } from '../simStore';
import { UNIT_COLORS } from '../theme';
import { useGeoJsonLayer } from '../map/useGeoJsonLayer';
import type { LngLat } from '../units/geometry';
import { routeCoords } from './useUnitLayer';

export const ROUTE_SOURCE = 'ops-routes';

export interface RouteLabel { id: string; at: LngLat; text: string; color: string }

/** Active routes, one per unit that is on its way. Coordinates are what is still ahead of the unit. */
export function buildRoutes(
  units: Record<string, UnitDelta>,
  incidents: Record<string, Incident>,
  assignments: Record<string, Assignment>,
  simRoute: { assignmentId: string; speedMps: number } | null,
): { fc: FeatureCollection<LineString>; labels: RouteLabel[] } {
  const features: FeatureCollection<LineString>['features'] = [];
  const labels: RouteLabel[] = [];
  for (const a of Object.values(assignments)) {
    const u = units[a.unit_id];
    const inc = incidents[a.incident_id];
    if (!u?.position || !inc?.location || u.status !== 'en_route') continue;
    if (inc.status === 'resolved' || inc.status === 'dismissed') continue;
    const here: LngLat = [u.position.lon, u.position.lat];
    const full = routeCoords(a.route_geojson);
    const rest = full && full.length > 1 ? remainingCoords(full, here) : [here, [inc.location.lon, inc.location.lat] as LngLat];
    const metres = lengthM(rest);
    const speed = simRoute?.assignmentId === a.id ? simRoute.speedMps : URBAN_SPEED_MPS;
    const color = UNIT_COLORS[u.type ?? ''] ?? '#f59e0b';
    features.push({ type: 'Feature', properties: { id: a.id, color }, geometry: { type: 'LineString', coordinates: rest } });
    labels.push({ id: a.id, at: midpoint(rest), color, text: `${u.callsign ?? u.id}  ${formatKm(metres)}  ETA ${formatEta(metres / speed)}` });
  }
  return { fc: { type: 'FeatureCollection', features }, labels };
}

export function useRouteLayer(
  map: maplibregl.Map | null,
  units: Record<string, UnitDelta>,
  incidents: Record<string, Incident>,
  assignments: Record<string, Assignment>,
): void {
  const simRoute = useSimStore((s) => s.route);
  const { fc, labels } = useMemo(() => buildRoutes(units, incidents, assignments, simRoute), [units, incidents, assignments, simRoute]);
  useGeoJsonLayer(map, ROUTE_SOURCE, fc, [
    { id: 'ops-routes-casing', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#080808', 'line-width': 8, 'line-opacity': 0.85 } },
    { id: 'ops-routes-line', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-opacity': 0.95 } },
  ]);

  const markers = useRef(new Map<string, maplibregl.Marker>());
  useEffect(() => {
    if (!map) return;
    const live = new Set(labels.map((l) => l.id));
    for (const [id, m] of markers.current) {
      if (!live.has(id)) { m.remove(); markers.current.delete(id); }
    }
    for (const l of labels) {
      let m = markers.current.get(l.id);
      if (!m) {
        const el = document.createElement('div');
        el.className = 'pointer-events-none whitespace-nowrap rounded-md border border-white/20 bg-[#080808]/95 px-2 py-0.5 text-[11px] font-semibold text-neutral-100 shadow-lg';
        m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat(l.at).addTo(map);
        markers.current.set(l.id, m);
      }
      m.setLngLat(l.at);
      const el = m.getElement();
      el.textContent = l.text;
      el.style.borderColor = l.color;
    }
  }, [map, labels]);
  useEffect(() => () => { markers.current.forEach((m) => m.remove()); markers.current.clear(); }, []);
}
