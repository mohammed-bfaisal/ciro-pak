import type { StyleSpecification } from 'maplibre-gl';
import { CITY_REGISTRY } from '../data/cities';

export const DARK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

export type MapStyleKey = 'satellite' | 'dark';

/** Esri World Imagery — free public raster tiles, no API key required. */
export const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'satellite-tiles': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: 'Esri, Maxar, Earthstar Geographics',
      maxzoom: 19,
    },
    'satellite-labels': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: 'satellite-base', type: 'raster', source: 'satellite-tiles' },
    { id: 'satellite-labels', type: 'raster', source: 'satellite-labels' },
  ],
};

export function getMapStyle(key: MapStyleKey): string | StyleSpecification {
  return key === 'satellite' ? SATELLITE_STYLE : DARK_STYLE;
}

export const CITY_COORDS = Object.fromEntries(
  Object.entries(CITY_REGISTRY).map(([city, metadata]) => [
    city,
    {
      center: metadata.center,
      zoom: metadata.zoom,
      label: metadata.label,
    },
  ])
) as {
  [K in keyof typeof CITY_REGISTRY]: {
    center: [number, number];
    zoom: number;
    label: string;
  };
};
