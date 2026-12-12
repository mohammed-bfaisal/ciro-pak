import { useEffect } from 'react';
import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { LayerSpecification } from 'maplibre-gl';
import { runWhenStyleReady } from '../../components/map/mapOverlayLifecycle';

/**
 * Keeps one GeoJSON source and its layers on the map. Safe across style swaps, because the
 * source and layers are added again each time the style reloads. Data changes only call setData.
 */
export function useGeoJsonLayer(
  map: maplibregl.Map | null,
  sourceId: string,
  data: FeatureCollection,
  layers: Array<Omit<LayerSpecification, 'source'>>,
  options: { enabled?: boolean } = {},
): void {
  const enabled = options.enabled ?? true;

  // Add or re-add the source and layers.
  useEffect(() => {
    if (!map || !enabled) return;
    const ensure = () => {
      if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data });
      for (const layer of layers) {
        if (!map.getLayer(layer.id)) map.addLayer({ ...layer, source: sourceId } as LayerSpecification);
      }
    };
    const stop = runWhenStyleReady(map, ensure);
    return () => {
      stop();
      try {
        for (const layer of layers) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      } catch {
        // The map may already be disposed.
      }
    };
    // `data` and `layers` are read when the style is ready. Data updates go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sourceId, enabled]);

  // Push new data.
  useEffect(() => {
    if (!map || !enabled) return;
    const src = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
    src?.setData(data);
  }, [map, sourceId, data, enabled]);
}
