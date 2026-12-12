import { useEffect, useRef, useState, type ReactNode } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { applyCiroDarkTheme, CITY_COORDS, getMapStyle } from '../../constants/mapStyles';
import { runWhenStyleReady } from '../../components/map/mapOverlayLifecycle';
import { useSettingsStore } from '../../store/settingsStore';
import type { City } from '../../types';
import { MapContext } from './MapContext';

interface MapCanvasProps {
  city: City;
  children?: ReactNode;
  className?: string;
}

/**
 * Owns the MapLibre instance, the black and amber re-theme and resizing. Layers are separate
 * hooks that read the map from MapContext, so each can be added or removed on its own (T-11).
 */
export function MapCanvas({ city, children, className = '' }: MapCanvasProps) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const mapStyle = useSettingsStore((s) => s.mapStyle);
  const first = useRef(true);

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      style: getMapStyle(useSettingsStore.getState().mapStyle),
      center: CITY_COORDS[city].center,
      zoom: CITY_COORDS[city].zoom,
      attributionControl: false,
      refreshExpiredTiles: false,
      maxTileCacheSize: 320,
    });
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(el.current);
    setMap(m);
    return () => {
      ro.disconnect();
      m.remove();
      setMap(null);
    };
    // The map is created once. City changes fly the camera below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-theme whenever the dark style (re)loads.
  useEffect(() => {
    if (!map || mapStyle !== 'dark') return;
    return runWhenStyleReady(map, () => applyCiroDarkTheme(map));
  }, [map, mapStyle]);

  useEffect(() => {
    if (!map) return;
    if (first.current) { first.current = false; return; }
    map.setStyle(getMapStyle(mapStyle));
  }, [map, mapStyle]);

  useEffect(() => {
    if (!map) return;
    map.easeTo({ center: CITY_COORDS[city].center, zoom: CITY_COORDS[city].zoom, duration: 600, essential: true });
  }, [map, city]);

  return (
    <MapContext.Provider value={map}>
      <div ref={el} className={`absolute inset-0 ${className}`} data-testid="map-canvas" role="region" aria-label="Incident map" />
      {children}
    </MapContext.Provider>
  );
}
