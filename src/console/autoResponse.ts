// Automatic response. Whenever an incident appears, real or simulated, send the right units to it.
// Two engines behind one executor.
//  rules  : plain code. Work out what the incident needs, take the nearest free unit of each type.
//  agents : four small agents hand work along (triage, resources, routing, verifier) and write a trace.
//           Triage may ask the model for extra needs, it falls back to the rules when the model is not reachable.
import { askAgent } from '../api/agents';
import { useOpsStore } from '../ops/opsStore';
import type { Incident, UnitDelta, UnitType } from '../ops/types';
import { useConsoleStore } from './consoleStore';
import { buildDispatch, canDispatch } from './dispatch';
import { needChips } from './incidents';
import { roadRoute } from './sim';
import { useSimStore } from './simStore';
import { buildRoute, distanceM, pointAt, type LngLat } from './units/geometry';

export type ResponseMode = 'off' | 'rules' | 'agents';
export interface Pick { unitId: string; callsign: string; type: UnitType; straightM: number; roadM?: number; etaS?: number; coords?: LngLat[]; why: string }
export interface Plan { incidentId: string; mode: ResponseMode; picks: Pick[]; unmet: UnitType[]; log: string[]; at: string }

type Located = UnitDelta & { position: { lat: number; lon: number } };
const posOf = (p: { lat: number; lon: number }): LngLat => [p.lon, p.lat];
const km = (m: number) => `${(m / 1000).toFixed(1)} km`;

/** Unit types still missing for an incident, counting units already assigned to it. */
export function missingTypes(incident: Incident, units: Record<string, UnitDelta>, assignedUnitIds: string[]): UnitType[] {
  const assigned = assignedUnitIds.map((id) => units[id]?.type).filter((t): t is UnitType => !!t);
  return needChips(incident, assigned).filter((c) => !c.filled).map((c) => c.unit);
}

/** Free units of one type, nearest first, never one that is already picked. */
export function candidates(incident: Incident, units: Record<string, UnitDelta>, type: UnitType, taken: Set<string>): (Located & { straightM: number })[] {
  return Object.values(units)
    .filter((u): u is Located => u.type === type && !!u.position && !taken.has(u.id) && canDispatch(u, incident).ok)
    .map((u) => ({ ...u, straightM: distanceM(posOf(u.position), posOf(incident.location!)) }))
    .sort((a, b) => a.straightM - b.straightM);
}

/** No agents. Nearest free unit for every missing need. */
export function planRules(incident: Incident, units: Record<string, UnitDelta>, assignedUnitIds: string[]): Plan {
  const log: string[] = [];
  const picks: Pick[] = [];
  const unmet: UnitType[] = [];
  const taken = new Set(assignedUnitIds);
  const need = missingTypes(incident, units, assignedUnitIds);
  log.push(`Rules: ${incident.type.replace('_', ' ')} at ${incident.severity ?? 'medium'} severity needs ${need.length ? need.join(', ') : 'nothing more'}.`);
  for (const t of need) {
    const c = candidates(incident, units, t, taken)[0];
    if (!c) { unmet.push(t); log.push(`No free ${t.replace('_', ' ')}.`); continue; }
    taken.add(c.id);
    picks.push({ unitId: c.id, callsign: c.callsign ?? c.id, type: t, straightM: c.straightM, why: `nearest free ${t.replace('_', ' ')}, ${km(c.straightM)} away` });
    log.push(`Pick ${c.callsign ?? c.id}, nearest free ${t.replace('_', ' ')}, ${km(c.straightM)} away.`);
  }
  return { incidentId: incident.id, mode: 'rules', picks, unmet, log, at: new Date().toISOString() };
}

const UNIT_TYPES: UnitType[] = ['ambulance', 'fire_truck', 'rescue_team', 'police_unit', 'water_tanker', 'medical_outreach'];

/** Agent 1. Gemini reads the incident and may add up to two needs. It never removes one. Offline rules answer when it cannot. */
async function triageAgent(incident: Incident, base: UnitType[], log: string[]): Promise<UnitType[]> {
  const need = [...base];
  const r = await askAgent('triage', { incident: { type: incident.type, severity: incident.severity ?? 'medium', place: incident.address_text ?? 'unknown', hazards: incident.extracted?.hazards?.value }, planned: base });
  if (r?.extra) {
    const ok = r.extra.filter((x): x is UnitType => UNIT_TYPES.includes(x as UnitType)).slice(0, 2);
    need.push(...ok);
    log.push(`Triage agent (Gemini): ${ok.length ? 'adds ' + ok.join(', ') : 'agrees with the planned needs'}${r.reason ? '. ' + r.reason : '.'}`);
    return need;
  }
  log.push(`Triage agent (offline rules): ${incident.type.replace('_', ' ')}, ${incident.severity ?? 'medium'}, needs ${need.join(', ') || 'nothing more'}.`);
  return need;
}

/** Agents. Triage, resources, routing on real roads, a Gemini dispatcher that chooses, and a verifier that can veto. */
export async function planAgents(incident: Incident, units: Record<string, UnitDelta>, assignedUnitIds: string[]): Promise<Plan> {
  const log: string[] = [];
  const unmet: UnitType[] = [];
  const taken = new Set(assignedUnitIds);
  const need = await triageAgent(incident, missingTypes(incident, units, assignedUnitIds), log);
  // Resource and routing agents. For each need, the nearest three free units with their road distance.
  type Routed = { u: Located & { straightM: number }; roadM: number; coords?: LngLat[]; real: boolean };
  const pools = new Map<UnitType, Routed[]>();
  const reserved = new Set(taken);
  for (const t of need) {
    const pool = candidates(incident, units, t, reserved).slice(0, 3);
    if (!pool.length) { unmet.push(t); log.push(`Resource agent: no free ${t.replace('_', ' ')}.`); continue; }
    const routed: Routed[] = await Promise.all(pool.map(async (u) => {
      const r = await roadRoute(u.position.lon, u.position.lat, incident.location!.lon, incident.location!.lat);
      return { u, roadM: r?.distanceMeters ?? u.straightM * 1.3, coords: r?.coords, real: !!r };
    }));
    routed.sort((a, b) => a.roadM - b.roadM);
    pools.set(t, routed);
    pool.forEach((u) => reserved.add(u.id));
    log.push(`Routing agent: ${t.replace('_', ' ')} candidates ${routed.map((r) => `${r.u.callsign} ${km(r.roadM)}`).join(', ')}.`);
  }
  // Dispatcher agent. Gemini chooses one unit per need. Its answer is checked against the candidate list, so it cannot invent a unit.
  const chosen = new Map<UnitType, Routed>();
  const types = [...pools.keys()];
  const ai = types.length ? await askAgent('dispatcher', {
    incident: { type: incident.type, severity: incident.severity ?? 'medium', place: incident.address_text ?? 'unknown' },
    candidates: Object.fromEntries(types.map((t) => [t, pools.get(t)!.map((r) => ({ id: r.u.id, callsign: r.u.callsign ?? r.u.id, road_km: +(r.roadM / 1000).toFixed(1) }))])),
  }) : null;
  const used = new Set<string>();
  for (const p of ai?.picks ?? []) {
    const hit = pools.get(p.type as UnitType)?.find((r) => r.u.id === p.unit_id);
    if (hit && !chosen.has(p.type as UnitType) && !used.has(hit.u.id)) { chosen.set(p.type as UnitType, hit); used.add(hit.u.id); log.push(`Dispatcher agent (Gemini): ${hit.u.callsign} for ${p.type.replace('_', ' ')}${p.reason ? '. ' + p.reason : '.'}`); }
  }
  for (const t of types) {
    if (chosen.has(t)) continue;
    const best = pools.get(t)!.find((r) => !used.has(r.u.id));
    if (!best) { unmet.push(t); continue; }
    chosen.set(t, best); used.add(best.u.id);
    log.push(`Dispatcher agent (${ai ? 'Gemini gave no valid pick, rules' : 'offline rules'}): ${best.u.callsign}, shortest road route ${km(best.roadM)}.`);
  }
  const picks: Pick[] = [...chosen.entries()].map(([t, r]) => ({ unitId: r.u.id, callsign: r.u.callsign ?? r.u.id, type: t, straightM: r.u.straightM, roadM: r.roadM, coords: r.coords, why: `${km(r.roadM)} by road` }));
  // Verifier agent. Local checks always run. Gemini may add a veto on top.
  const dup = picks.length !== new Set(picks.map((p) => p.unitId)).size;
  const v = picks.length ? await askAgent('verifier', { incident: { type: incident.type, severity: incident.severity ?? 'medium' }, plan: picks.map((p) => ({ type: p.type, callsign: p.callsign, road_km: +((p.roadM ?? 0) / 1000).toFixed(1) })), unmet }) : null;
  // A veto from the model is shown to the operator but never blocks the primary unit. A crisis must always get a response.
  log.push(`Verifier agent (${v ? 'Gemini' : 'local checks'}): ${dup ? 'double booking found, plan rejected' : v?.approve === false ? 'raises concerns, units still sent. ' + (v.concerns ?? []).join('; ') : 'plan cleared'}${v?.approve !== false && v?.concerns?.length ? '. Notes ' + v.concerns.join('; ') : ''}${unmet.length ? '. Still missing ' + unmet.join(', ') : ''}.`);
  return { incidentId: incident.id, mode: 'agents', picks: dup ? [] : picks, unmet, log, at: new Date().toISOString() };
}

const drivers = new Map<string, ReturnType<typeof setInterval>>();
let serial = 0;

/** Sends every pick along a road route. Units move on the map and the incident becomes on scene when all arrive. */
export async function executePlan(plan: Plan): Promise<void> {
  const ops = useOpsStore.getState();
  const incident = ops.incidents[plan.incidentId];
  if (!incident?.location) return;
  for (const p of plan.picks) {
    const st = useOpsStore.getState();
    const unit = st.units[p.unitId];
    const cur = st.incidents[plan.incidentId];
    if (!unit || !cur || !canDispatch(unit, cur).ok) continue;
    serial += 1;
    const r = p.coords ? { coords: p.coords, distanceMeters: p.roadM ?? 0 } : await roadRoute(unit.position!.lon, unit.position!.lat, cur.location!.lon, cur.location!.lat);
    let coords: LngLat[] = r?.coords?.length ? r.coords : [posOf(unit.position!), posOf(cur.location!)];
    if (distanceM(coords[0], posOf(unit.position!)) > 30) coords = [posOf(unit.position!), ...coords];
    const route = buildRoute(coords);
    const realEtaS = route.length / 12;
    const T = Math.min(45, Math.max(18, realEtaS / 12));
    const id = `a-auto-${serial}`;
    buildDispatch(unit, cur, new Date().toISOString(), id).forEach((b) => {
      const body = b.type === 'assignment.created'
        ? { ...b, assignment: { ...b.assignment, created_by: 'suggestion', eta_s: Math.round(realEtaS), route_geojson: { type: 'LineString', coordinates: coords } } }
        : b;
      useOpsStore.getState().applyLocal(body as never);
    });
    let t = 0;
    drivers.get(p.unitId) && clearInterval(drivers.get(p.unitId)!);
    drivers.set(p.unitId, setInterval(() => {
      t += 0.5;
      const f = Math.min(1, t / T);
      const at = pointAt(route, f * route.length);
      useOpsStore.getState().applyLocal({ type: 'unit.updated', unit: { id: p.unitId, position: { lat: at.pos[1], lon: at.pos[0] }, heading: at.bearing, status: f >= 1 ? 'on_scene' : 'en_route' } });
      if (f >= 1) {
        clearInterval(drivers.get(p.unitId)!); drivers.delete(p.unitId);
        const s = useOpsStore.getState();
        const mine = Object.values(s.assignments).filter((a) => a.incident_id === plan.incidentId);
        const done = mine.every((a) => s.units[a.unit_id]?.status === 'on_scene');
        const inc = s.incidents[plan.incidentId];
        if (done && inc && inc.status === 'dispatched') s.applyLocal({ type: 'incident.updated', incident: { ...inc, status: 'on_scene' } });
      }
    }, 500));
  }
}

// ---- the responder that watches the stream ----
const seen = new Set<string>();
const attempts = new Map<string, number>();
let started = false;
let busy = false;

async function respond(incidentId: string): Promise<void> {
  const mode = useSimStore.getState().autoMode;
  if (mode === 'off') return;
  const st = useOpsStore.getState();
  const inc = st.incidents[incidentId];
  if (!inc?.location || inc.status === 'resolved' || inc.status === 'dismissed') return;
  // The speeding flow dispatches its own police unit from the CCTV panel.
  if (useSimStore.getState().active?.incidentId === incidentId && useSimStore.getState().active?.scenarioId === 'speeding') return;
  const assigned = Object.values(st.assignments).filter((a) => a.incident_id === incidentId).map((a) => a.unit_id);
  const plan = mode === 'agents' ? await planAgents(inc, st.units, assigned) : planRules(inc, st.units, assigned);
  useSimStore.getState().set({ plans: { ...useSimStore.getState().plans, [incidentId]: plan } });
  if (plan.picks.length) {
    await executePlan(plan);
    useConsoleStore.getState().setNotice(`${plan.mode === 'agents' ? 'Agents' : 'Rules'} sent ${plan.picks.map((p) => p.callsign).join(', ')}`);
  }
  if (plan.unmet.length) attempts.set(incidentId, (attempts.get(incidentId) ?? 0) + 1); else attempts.delete(incidentId);
}

/** Call once. Reacts to every new incident and retries needs that had no free unit yet. */
export function startAutoResponder(): () => void {
  if (started) return () => undefined;
  started = true;
  Object.keys(useOpsStore.getState().incidents).forEach((id) => seen.add(id));
  const unsub = useOpsStore.subscribe((s) => {
    for (const id of Object.keys(s.incidents)) {
      if (!seen.has(id) && s.incidents[id].location) { seen.add(id); void respond(id); }
    }
  });
  const retry = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { for (const [id, n] of attempts) if (n < 8) await respond(id); } finally { busy = false; }
  }, 8000);
  return () => { unsub(); clearInterval(retry); started = false; };
}
