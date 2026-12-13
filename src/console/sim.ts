// Incident simulator driver. Plays scripted calls into opsStore with local events, so the console
// behaves as it would with a live server. Everything it makes is labelled SIMULATED in the UI.
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import type { Incident, UnitDelta } from '../ops/types';
import { useConsoleStore } from './consoleStore';
import { buildDispatch, canDispatch } from './dispatch';
import { offsetPoint } from './routes';
import { partials, pickPlace, scenarioById, type Scenario } from './scenarios';
import { useSimStore, type SimFlag } from './simStore';
import { findDuplicate, mergeCaller } from '../realism/dedupe';
import { bearingDeg, buildRoute, distanceM, pointAt, type LngLat } from './units/geometry';

const SEVERITY_PRIORITY: Record<string, number> = { low: 25, medium: 50, high: 75, critical: 90 };
const STEP_MS = 650;
const counts: Record<string, number> = {};
let serial = 0;
let timers: ReturnType<typeof setTimeout>[] = [];
let driver: ReturnType<typeof setInterval> | null = null;
let audioEl: HTMLAudioElement | null = null;

const nowIso = () => useOpsStore.getState().lastAt ?? new Date().toISOString();
const apply = (b: Record<string, unknown> & { type: string }) => useOpsStore.getState().applyLocal(b);
const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };

function tryAudio(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const el = new Audio(url);
    let done = false;
    const end = (ok: boolean) => { if (!done) { done = true; resolve(ok); } };
    el.addEventListener('playing', () => { audioEl = el; end(true); });
    el.addEventListener('error', () => end(false));
    el.play().catch(() => end(false));
    setTimeout(() => end(false), 2500);
  });
}

/** Plays /demo/calls/<id>.mp3 or .ogg when the file exists, otherwise a synthetic browser voice. */
export async function playCall(id: string, text: string): Promise<void> {
  const sim = useSimStore.getState();
  if (await tryAudio(`/demo/calls/${id}.mp3`) || await tryAudio(`/demo/calls/${id}.ogg`)) { sim.set({ audio: 'recording' }); return; }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.02;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    sim.set({ audio: 'synthetic voice' });
  }
}

export function stopSim(): void {
  timers.forEach(clearTimeout);
  timers = [];
  if (driver) clearInterval(driver);
  driver = null;
  audioEl?.pause();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

function incidentFor(sc: Scenario, id: string, callId: string, place: { name: string; lat: number; lon: number }): Incident {
  return {
    id, type: sc.type, status: 'new',
    location: { lat: place.lat, lon: place.lon }, location_confidence: 0.9,
    address_text: place.name, severity: sc.severity, credibility: 0.85,
    priority: SEVERITY_PRIORITY[sc.severity], signal_ids: [callId], assignment_ids: [], verdict_ids: [],
    extracted: {
      type: { value: sc.kind, confidence: 0.92 },
      location: { value: place.name, confidence: 0.9 },
      hazards: { value: sc.cctv ? 'Vehicle speeding, risk to other road users' : 'Reported by caller', confidence: 0.7 },
    },
    created_at: nowIso(),
  };
}

/** One click on the menu. Starts a scripted call, then creates the incident and zooms the map to it. */
let lastTrigger: { scenarioId: string; place: { name: string; lat: number; lon: number } } | null = null;

/** A second caller reporting the last incident again, a few metres from the first. */
export function triggerRepeatCaller(): string | null {
  if (!lastTrigger) { useConsoleStore.getState().setNotice('Start an incident first, then add another caller'); return null; }
  const { scenarioId, place } = lastTrigger;
  return triggerScenario(scenarioId, { ...place, lat: place.lat + 0.0004, lon: place.lon + 0.0003 });
}

export function triggerScenario(scenarioId: string, placeOverride?: { name: string; lat: number; lon: number }): string | null {
  const sc = scenarioById(scenarioId);
  if (!sc) return null;
  serial += 1;
  const n = counts[sc.id] ?? 0;
  counts[sc.id] = n + 1;
  const city = useCityStore.getState().city;
  const place = placeOverride ?? pickPlace(sc, city, n);
  if (!placeOverride) lastTrigger = { scenarioId: sc.id, place };
  const callId = `sim-call-${serial}`;
  const incidentId = `sim-inc-${serial}`;
  const sim = useSimStore.getState();
  if (sc.cctv) { stopSim(); sim.set({ active: { incidentId, scenarioId: sc.id, place: place.name, lat: place.lat, lon: place.lon, stage: 'call' }, flag: null, route: null, speeder: null }); }

  apply({ type: 'call.received', call: { id: callId, from_masked: `+92 3** *** ${String(100 + serial * 7).slice(-3)}`, started_at: nowIso(), language_hint: 'en' } });
  void playCall(sc.id, sc.transcript);
  const steps = partials(sc.transcript, 6);
  steps.forEach((text, i) => later((i + 1) * STEP_MS, () => apply({ type: 'call.transcript.partial', callId, text })));
  const finalAt = (steps.length + 1) * STEP_MS;
  later(finalAt, () => {
    apply({ type: 'call.transcript.final', callId, text: sc.transcript, lang: 'en' });
    const made = incidentFor(sc, incidentId, callId, place);
    const dup = findDuplicate(Object.values(useOpsStore.getState().incidents), { type: made.type, lat: place.lat, lon: place.lon, at: made.created_at });
    if (dup) {
      const merged = mergeCaller(dup, callId);
      apply({ type: 'incident.updated', incident: merged });
      useConsoleStore.getState().selectIncident(dup.id);
      useConsoleStore.getState().setNotice(`Same incident. This call joined ${dup.address_text ?? 'the open incident'}, now ${merged.signal_ids.length} callers, credibility up.`);
      return;
    }
    apply({ type: 'incident.created', incident: made });
    useConsoleStore.getState().selectIncident(incidentId);
    useSimStore.getState().set({ focus: { lat: place.lat, lon: place.lon, n: serial } });
    const cur = useSimStore.getState().active;
    if (sc.cctv && cur?.incidentId === incidentId) useSimStore.getState().set({ active: { ...cur, stage: 'located' } });
  });
  return incidentId;
}

export function openCctv(): void {
  const a = useSimStore.getState().active;
  if (a) useSimStore.getState().set({ active: { ...a, stage: 'cctv' } });
}

export function setFlag(flag: SimFlag): void {
  const s = useSimStore.getState();
  if (!s.active || s.flag) return;
  s.set({ flag, active: { ...s.active, stage: 'flagged' } });
}

const pointOf = (p: { lat: number; lon: number }): LngLat => [p.lon, p.lat];

const OSRM_HOSTS = [
  'https://router.project-osrm.org/route/v1/driving',
  'https://routing.openstreetmap.de/routed-car/route/v1/driving',
];

/** Road route straight from public OSRM servers, asking both at once and taking the first answer. */
export async function roadRoute(fromLng: number, fromLat: number, toLng: number, toLat: number): Promise<{ coords: LngLat[]; distanceMeters: number; provider: string } | null> {
  const ask = async (host: string) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(`${host}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`, { signal: ctl.signal });
      const d = await res.json() as { code: string; routes?: { distance: number; geometry: { coordinates: LngLat[] } }[] };
      const r = d.routes?.[0];
      if (d.code !== 'Ok' || !r?.geometry.coordinates.length) throw new Error('no route');
      return { coords: r.geometry.coordinates, distanceMeters: r.distance, provider: 'osrm' };
    } finally { clearTimeout(t); }
  };
  try { return await Promise.any(OSRM_HOSTS.map(ask)); } catch { return null; }
}

/** Picks the nearest free police unit, routes it to the intercept point and drives it there. */
export async function autoDispatch(): Promise<void> {
  const sim = useSimStore.getState();
  const a = sim.active;
  if (!a || !sim.flag || a.stage !== 'flagged') return;
  const st = useOpsStore.getState();
  const incident = st.incidents[a.incidentId];
  if (!incident?.location) return;
  const free = Object.values(st.units)
    .filter((u): u is UnitDelta & { position: { lat: number; lon: number } } => u.type === 'police_unit' && !!u.position && canDispatch(u, incident).ok)
    .sort((x, y) => distanceM(pointOf(x.position), pointOf(incident.location!)) - distanceM(pointOf(y.position), pointOf(incident.location!)));
  const unit = free[0];
  if (!unit) { useConsoleStore.getState().setNotice('No free police unit'); return; }

  const dest = offsetPoint(a, 70, 450);
  const found = await roadRoute(unit.position.lon, unit.position.lat, dest.lon, dest.lat);
  let coords: LngLat[] = found?.coords?.length ? found.coords : [pointOf(unit.position), [dest.lon, dest.lat]];
  if (distanceM(coords[0], pointOf(unit.position)) > 30) coords = [pointOf(unit.position), ...coords];
  const route = buildRoute(coords);
  // Real world speed is about 43 km/h. The demo plays that back faster so the run fits a presentation.
  const speedMps = 12;
  const realEtaS = route.length / speedMps;
  const T = Math.min(60, Math.max(25, realEtaS / 12));
  const compress = Math.round(realEtaS / T);
  const end = coords[coords.length - 1];
  const assignmentId = `a-sim-${serial}`;

  buildDispatch(unit, incident, nowIso(), assignmentId).forEach((b) => {
    if (b.type === 'assignment.created') {
      apply({ ...b, assignment: { ...b.assignment, eta_s: Math.round(realEtaS), route_geojson: { type: 'LineString', coordinates: coords } } });
    } else apply(b as never);
  });
  const provider = (found ? found.provider : 'estimate') as 'google' | 'osrm' | 'estimate';
  useSimStore.getState().set({
    fit: { coords, n: serial },
    active: { ...a, stage: 'dispatched' },
    route: { assignmentId, unitId: unit.id, callsign: unit.callsign ?? unit.id, coords, distanceM: found?.distanceMeters ?? route.length, etaS: Math.round(realEtaS), speedMps, compress, provider },
  });

  const from: LngLat = [incident.location.lon, incident.location.lat];
  const bearing = bearingDeg(from, end);
  const kmh = sim.flag.kmh;
  let elapsed = 0;
  if (driver) clearInterval(driver);
  driver = setInterval(() => {
    elapsed += 0.5;
    const p = Math.min(1, elapsed / T);
    const at = pointAt(route, p * route.length);
    apply({ type: 'unit.updated', unit: { id: unit.id, position: { lat: at.pos[1], lon: at.pos[0] }, heading: at.bearing, status: p >= 1 ? 'on_scene' : 'en_route' } });
    const eased = 1 - (1 - p) * (1 - p);
    useSimStore.getState().set({ speeder: { lon: from[0] + (end[0] - from[0]) * eased, lat: from[1] + (end[1] - from[1]) * eased, bearing, kmh: Math.round(kmh * (1 - 0.85 * p)) } });
    if (p >= 1) {
      if (driver) clearInterval(driver);
      driver = null;
      const cur = useOpsStore.getState().incidents[a.incidentId];
      if (cur) apply({ type: 'incident.updated', incident: { ...cur, status: 'on_scene' } });
      const s = useSimStore.getState();
      if (s.active) s.set({ active: { ...s.active, stage: 'arrived' } });
      useConsoleStore.getState().setNotice(`${unit.callsign ?? 'Police unit'} has stopped the vehicle`);
    }
  }, 500);
}
