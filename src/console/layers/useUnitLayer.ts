import { useEffect, useRef } from 'react';
import type maplibregl from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import type { Assignment, UnitDelta } from '../../ops/types';
import { runWhenStyleReady } from '../../components/map/mapOverlayLifecycle';
import { UNIT_COLORS } from '../theme';
import { UnitAnimator } from '../units/UnitAnimator';
import type { LngLat } from '../units/geometry';

export const UNIT_SOURCE = 'ops-units';
export const UNIT_LAYER = 'ops-units-arrow';
export const UNIT_HALO = 'ops-units-halo';
const ARROW = 'ops-unit-arrow';

/** Pulls [lng, lat] pairs out of a GeoJSON LineString or a Feature that holds one. */
export function routeCoords(geo: unknown): LngLat[] | null {
  const g = geo as { type?: string; coordinates?: unknown; geometry?: unknown } | null | undefined;
  if (!g) return null;
  if (g.type === 'Feature') return routeCoords(g.geometry);
  if (g.type === 'LineString' && Array.isArray(g.coordinates)) return g.coordinates as LngLat[];
  return null;
}

/** A white arrow that MapLibre tints per unit (SDF). Drawn once and added again after a style swap. */
function arrowImage(): ImageData {
  const size = 48;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(size / 2, 5);
  ctx.lineTo(size - 9, size - 9);
  ctx.lineTo(size / 2, size - 17);
  ctx.lineTo(9, size - 9);
  ctx.closePath();
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

function frameCollection(frames: ReturnType<UnitAnimator['frames']>, meta: Map<string, UnitDelta>): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: frames.map((f) => {
      const u = meta.get(f.id);
      return {
        type: 'Feature' as const,
        properties: {
          id: f.id,
          bearing: f.bearing,
          color: UNIT_COLORS[u?.type ?? ''] ?? '#f5f5f5',
          idle: u?.status === 'available' || u?.status === 'out_of_service' ? 1 : 0,
        },
        geometry: { type: 'Point' as const, coordinates: f.pos },
      };
    }),
  };
}

/**
 * One GeoJSON source, one symbol layer and one requestAnimationFrame loop for every unit (EC-02).
 * Positions arrive at 1 Hz and are eased along the assignment route polyline each frame.
 */
export function useUnitLayer(
  map: maplibregl.Map | null,
  units: Record<string, UnitDelta>,
  assignments: Record<string, Assignment>,
): void {
  const animator = useRef(new UnitAnimator());
  const meta = useRef(new Map<string, UnitDelta>());
  const lastPos = useRef(new Map<string, string>());
  const dirty = useRef(true);

  // Feed server updates into the animator.
  useEffect(() => {
    const now = performance.now();
    const seen = new Set<string>();
    for (const u of Object.values(units)) {
      if (!u.position) continue;
      seen.add(u.id);
      meta.current.set(u.id, u);
      const key = `${u.position.lon},${u.position.lat}`;
      if (lastPos.current.get(u.id) === key) continue;
      lastPos.current.set(u.id, key);
      const a = u.assignment_id ? assignments[u.assignment_id] ?? Object.values(assignments).find((x) => x.unit_id === u.id) : Object.values(assignments).find((x) => x.unit_id === u.id);
      const route = a ? routeCoords(a.route_geojson) : null;
      animator.current.update(u.id, [u.position.lon, u.position.lat], now, route, a?.id ?? null);
      dirty.current = true;
    }
    for (const id of [...meta.current.keys()]) {
      if (!seen.has(id)) { meta.current.delete(id); lastPos.current.delete(id); animator.current.remove(id); dirty.current = true; }
    }
  }, [units, assignments]);

  // Source, layers and the frame loop.
  useEffect(() => {
    if (!map) return;
    const ensure = () => {
      if (!map.hasImage(ARROW)) map.addImage(ARROW, arrowImage(), { sdf: true });
      if (!map.getSource(UNIT_SOURCE)) map.addSource(UNIT_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      if (!map.getLayer(UNIT_HALO)) {
        map.addLayer({ id: UNIT_HALO, type: 'circle', source: UNIT_SOURCE,
          paint: { 'circle-radius': 15, 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['==', ['get', 'idle'], 1], 0.08, 0.22], 'circle-blur': 0.5 } });
      }
      if (!map.getLayer(UNIT_LAYER)) {
        map.addLayer({ id: UNIT_LAYER, type: 'symbol', source: UNIT_SOURCE,
          layout: { 'icon-image': ARROW, 'icon-size': 0.5, 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
          paint: { 'icon-color': ['get', 'color'], 'icon-halo-color': '#080808', 'icon-halo-width': 1.5, 'icon-opacity': ['case', ['==', ['get', 'idle'], 1], 0.6, 1] } });
      }
      dirty.current = true;
    };
    const stop = runWhenStyleReady(map, ensure);

    let raf = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!dirty.current && !animator.current.active) return;
      const src = map.getSource(UNIT_SOURCE) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(frameCollection(animator.current.frames(t), meta.current));
      dirty.current = animator.current.active;
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      stop();
      try {
        for (const id of [UNIT_LAYER, UNIT_HALO]) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(UNIT_SOURCE)) map.removeSource(UNIT_SOURCE);
        if (map.hasImage(ARROW)) map.removeImage(ARROW);
      } catch { /* map already disposed */ }
    };
  }, [map]);
}
