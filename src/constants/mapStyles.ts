import type maplibregl from 'maplibre-gl';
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

/**
 * Layer ids whose fill/line/background color gets replaced when the dark
 * base style loads, swapping CARTO's default blue-gray roads-on-black for
 * CIRO-PAK's own black-and-amber palette. Labels, casings and boundaries are
 * left alone — they're already neutral and reworking them risks hurting
 * legibility for no visual gain. Values mirror the CSS vars in index.css
 * (--color-void, --color-amber, --color-amber-dim, --color-orange).
 */
const CIRO_DARK_RECOLOR: Record<string, string> = {
  background: '#080808',
  landcover: '#080808',
  landuse: '#080808',
  park_national_park: '#080808',
  park_nature_reserve: '#080808',
  water: '#0f0f0f',
  waterway: 'rgba(42, 42, 42, 1)',
  'building-top': '#161616',

  // Minor/service roads: dark neutral — a road, not a landmark.
  road_minor_fill: '#2a2a2a',
  road_service_fill: '#161616',
  bridge_minor_fill: '#2a2a2a',
  bridge_service_fill: '#161616',

  // Secondary roads: dim amber instead of blue-gray.
  road_sec_fill_noramp: 'rgba(245, 158, 11, 0.22)',
  bridge_sec_fill: 'rgba(245, 158, 11, 0.22)',

  // Primary roads: brighter amber.
  road_pri_fill_noramp: 'rgba(245, 158, 11, 0.4)',
  road_pri_fill_ramp: 'rgba(245, 158, 11, 0.4)',
  bridge_pri_fill: 'rgba(245, 158, 11, 0.4)',

  // Trunk roads: amber-dim/orange blend.
  road_trunk_fill_noramp: 'rgba(217, 119, 6, 0.5)',
  road_trunk_fill_ramp: 'rgba(217, 119, 6, 0.5)',
  bridge_trunk_fill: 'rgba(217, 119, 6, 0.5)',

  // Motorways: the brightest, most saturated accent — orange.
  road_mot_fill_noramp: 'rgba(234, 88, 12, 0.6)',
  road_mot_fill_ramp: 'rgba(234, 88, 12, 0.6)',
  bridge_mot_fill: 'rgba(234, 88, 12, 0.6)',
};

/**
 * Re-themes the loaded dark base style to CIRO-PAK's own black-and-amber
 * palette instead of CARTO's default blue-gray. Call this every time the
 * dark style (re)loads (e.g. from runWhenStyleReady) — it no-ops safely for
 * any layer id the base style doesn't have, so it's harmless to call when
 * the satellite style is active too.
 */
export function applyCiroDarkTheme(map: maplibregl.Map): void {
  const style = map.getStyle();
  if (!style) return;
  for (const layer of style.layers ?? []) {
    const color = CIRO_DARK_RECOLOR[layer.id];
    if (color === undefined) continue;
    const prop =
      layer.type === 'background'
        ? 'background-color'
        : layer.type === 'fill'
          ? 'fill-color'
          : layer.type === 'line'
            ? 'line-color'
            : null;
    if (!prop) continue;
    try {
      map.setPaintProperty(layer.id, prop, color);
    } catch {
      // Layer may not support this paint property on this style version — skip it.
    }
  }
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
