import { useEffect } from 'react';
import type maplibregl from 'maplibre-gl';
import { runWhenStyleReady } from '../../components/map/mapOverlayLifecycle';
import { gibsTileUrl, satLayer, type SatLayerId } from '../../world/satellite';

const SRC = 'gibs-daily';
const LAYER = 'gibs-daily-raster';

/** A NASA GIBS daily image over the map. It sits under the incident, route and unit layers so they stay readable. */
export function useSatelliteLayer(map: maplibregl.Map | null, on: boolean, layerId: SatLayerId, day: string): void {
  useEffect(() => {
    if (!map || !on) return;
    const layer = satLayer(layerId);
    const remove = () => {
      try {
        if (map.getLayer(LAYER)) map.removeLayer(LAYER);
        if (map.getSource(SRC)) map.removeSource(SRC);
      } catch {
        // The map may already be disposed.
      }
    };
    const ensure = () => {
      remove();
      map.addSource(SRC, { type: 'raster', tiles: [gibsTileUrl(layer, day)], tileSize: 256, maxzoom: layer.maxzoom, attribution: 'Imagery NASA GIBS' });
      const layers = map.getStyle().layers as Array<{ id: string; type: string; source?: string }>;
      const before = layers.find((l) => l.type !== 'background' && l.source && map.getSource(l.source)?.type === 'geojson')?.id;
      map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': layer.opacity } }, before);
    };
    const stop = runWhenStyleReady(map, ensure);
    return () => { stop(); remove(); };
  }, [map, on, layerId, day]);
}
