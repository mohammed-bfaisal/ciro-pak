// Incident simulator catalogue. Every scenario is a scripted 911 call. Nothing here is real data.
import type { IncidentType, Severity } from '../ops/types';
import type { City } from '../types';

export interface Place { name: string; lat: number; lon: number }

export interface Scenario {
  id: string;
  label: string;
  type: IncidentType;
  severity: Severity;
  /** What the incident says on the extraction card. */
  kind: string;
  transcript: string;
  places: Partial<Record<City, Place[]>> & { karachi: Place[] };
  /** The full flow with CCTV, speed flag and auto dispatch. */
  cctv?: boolean;
}

// Place coordinates are approximate public map positions (ASSUMPTION, same as the gazetteer).
const KHI = {
  faisal: { name: 'Shahrah-e-Faisal near Karsaz', lat: 24.8678, lon: 67.0825 },
  clifton: { name: 'Clifton', lat: 24.8138, lon: 67.0299 },
  korangi: { name: 'Korangi', lat: 24.835, lon: 67.132 },
  lyari: { name: 'Lyari', lat: 24.8742, lon: 66.9945 },
  saddar: { name: 'Saddar', lat: 24.8607, lon: 67.0261 },
};
const ISB = {
  faizabad: { name: 'Faizabad interchange', lat: 33.6639, lon: 73.0816 },
  blue: { name: 'Blue Area', lat: 33.7077, lon: 73.0501 },
  i8: { name: 'I-8 Markaz', lat: 33.667, lon: 73.07 },
  mosque: { name: 'Faisal Mosque road', lat: 33.7295, lon: 73.0372 },
};

export const SCENARIOS: Scenario[] = [
  {
    id: 'speeding', label: 'Speeding vehicle on a main road', type: 'road_accident', severity: 'high', kind: 'Speeding vehicle', cctv: true,
    transcript: 'Hello, there is a car going very fast on the main road, he is overtaking from the wrong side and nearly hit a motorbike. Please send the police.',
    places: { karachi: [KHI.faisal], islamabad: [ISB.faizabad] },
  },
  {
    id: 'fire', label: 'Building fire', type: 'fire', severity: 'critical', kind: 'Building fire',
    transcript: 'There is a big fire on the second floor of a shop, thick black smoke, people are on the road. Please send the fire brigade.',
    places: { karachi: [KHI.lyari, KHI.saddar], islamabad: [ISB.blue] },
  },
  {
    id: 'flood', label: 'Street flooding', type: 'flood', severity: 'high', kind: 'Flooded road',
    transcript: 'Water is up to the knees on our street and a car is stuck. Children are on the first floor. We need a rescue boat.',
    places: { karachi: [KHI.korangi, KHI.clifton], islamabad: [ISB.i8] },
  },
  {
    id: 'accident', label: 'Road accident', type: 'road_accident', severity: 'high', kind: 'Collision',
    transcript: 'Two cars crashed at the signal, one person is bleeding and not moving. Please send an ambulance quickly.',
    places: { karachi: [KHI.saddar, KHI.faisal], islamabad: [ISB.blue, ISB.faizabad] },
  },
  {
    id: 'medical', label: 'Medical emergency', type: 'medical', severity: 'medium', kind: 'Collapsed person',
    transcript: 'An old man has collapsed in the market and is not responding. He is breathing slowly. Please send help.',
    places: { karachi: [KHI.clifton, KHI.lyari], islamabad: [ISB.mosque] },
  },
  {
    id: 'crowd', label: 'Crowd unrest', type: 'crowd_unrest', severity: 'medium', kind: 'Crowd disturbance',
    transcript: 'A big crowd is fighting near the bus stop, they are throwing stones and shops are closing. Police are needed.',
    places: { karachi: [KHI.korangi, KHI.saddar], islamabad: [ISB.i8] },
  },
];

export function scenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

/** Pick the n-th place for the city so repeated clicks make different, simultaneous incidents. */
export function pickPlace(s: Scenario, city: City, n: number): Place {
  const list = s.places[city] ?? s.places.karachi;
  return list[n % list.length];
}

/** Growing prefixes of the transcript, one per step, for the live partial text. */
export function partials(text: string, steps = 6): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  for (let i = 1; i <= steps; i += 1) out.push(words.slice(0, Math.ceil((words.length * i) / (steps + 1))).join(' '));
  return out;
}
