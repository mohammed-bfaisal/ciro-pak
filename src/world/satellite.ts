// Daily satellite imagery from NASA GIBS. Free, no key. Each layer is a real image made that day.
export type SatLayerId = 'truecolor' | 'fires' | 'rain';

export interface SatLayer {
  id: SatLayerId;
  label: string;
  note: string;
  gibs: string;
  matrix: string;
  ext: 'jpg' | 'png';
  maxzoom: number;
  opacity: number;
}

export const SAT_LAYERS: SatLayer[] = [
  { id: 'truecolor', label: 'True colour', note: 'VIIRS true colour, about 250 m a pixel, one pass a day.', gibs: 'VIIRS_SNPP_CorrectedReflectance_TrueColor', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', maxzoom: 9, opacity: 0.9 },
  { id: 'fires', label: 'Active fires', note: 'VIIRS thermal anomalies, 375 m, the fires seen that day.', gibs: 'VIIRS_SNPP_Thermal_Anomalies_375m_All', matrix: 'GoogleMapsCompatible_Level8', ext: 'png', maxzoom: 8, opacity: 1 },
  { id: 'rain', label: 'Rain rate', note: 'NASA IMERG rainfall, about 10 km, from satellite microwave sensors.', gibs: 'IMERG_Precipitation_Rate', matrix: 'GoogleMapsCompatible_Level6', ext: 'png', maxzoom: 6, opacity: 0.75 },
];

export const satLayer = (id: SatLayerId): SatLayer => SAT_LAYERS.find((l) => l.id === id) ?? SAT_LAYERS[0];

/** Tile template for MapLibre. GIBS orders the tile path as row then column, so y comes before x. */
export function gibsTileUrl(layer: SatLayer, day: string): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer.gibs}/default/${day}/${layer.matrix}/{z}/{y}/{x}.${layer.ext}`;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A day in UTC as YYYY-MM-DD, offset by whole days from now. */
export function isoDay(offsetDays = 0, now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
  return d.toISOString().slice(0, 10);
}

/** Today's pass is often not processed yet, so the newest day worth asking for is yesterday. Nothing before 2012 exists for VIIRS. */
export function clampDay(day: string, now: Date = new Date()): string {
  if (!DAY_RE.test(day)) return isoDay(-1, now);
  const newest = isoDay(-1, now);
  if (day > newest) return newest;
  if (day < '2012-03-01') return '2012-03-01';
  return day;
}

export const STORM_DAY_HINT = '2022-08-26';
