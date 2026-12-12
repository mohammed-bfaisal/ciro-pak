// Operator dispatch (spec 11.6). Pure builders plus one small local driver.
// The server stays the source of truth in live mode. The local path exists so the offline demo
// and the first tap feel instant, and so the console is usable before the optimizer lands (T-25).
import type { Assignment, Incident, OpsEvent, UnitDelta } from '../ops/types';
import { bearingDeg, distanceM } from './units/geometry';

/** Average urban speed in metres per second, about 29 km/h. ASSUMPTION, replaced by OSRM ETAs in T-24. */
export const URBAN_SPEED_MPS = 8;

type Body<T> = T extends unknown ? Omit<T, 'seq' | 'at'> : never;
export type OpsBody = Body<OpsEvent>;

export interface DispatchCheck { ok: boolean; reason?: string }

export function canDispatch(unit: UnitDelta | undefined, incident: Incident | undefined): DispatchCheck {
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  if (!incident) return { ok: false, reason: 'Unknown incident' };
  if (!unit.position) return { ok: false, reason: 'Unit has no position yet' };
  if (!incident.location) return { ok: false, reason: 'Incident has no location yet' };
  if (unit.status && unit.status !== 'available' && unit.status !== 'returning') return { ok: false, reason: 'Unit is busy' };
  if (incident.status === 'resolved' || incident.status === 'dismissed') return { ok: false, reason: 'Incident is closed' };
  return { ok: true };
}

export function etaSeconds(unit: UnitDelta, incident: Incident): number {
  if (!unit.position || !incident.location) return 0;
  const d = distanceM([unit.position.lon, unit.position.lat], [incident.location.lon, incident.location.lat]);
  return Math.max(10, Math.round(d / URBAN_SPEED_MPS));
}

/** Events that record an operator dispatch. Empty when the pair is not allowed. */
export function buildDispatch(unit: UnitDelta | undefined, incident: Incident | undefined, nowIso: string, assignmentId: string): OpsBody[] {
  if (!canDispatch(unit, incident).ok || !unit || !incident) return [];
  const assignment: Assignment = {
    id: assignmentId,
    unit_id: unit.id,
    incident_id: incident.id,
    eta_s: etaSeconds(unit, incident),
    created_by: 'operator',
    confirmed_at: nowIso,
  };
  const heading = bearingDeg([unit.position!.lon, unit.position!.lat], [incident.location!.lon, incident.location!.lat]);
  return [
    { type: 'assignment.created', assignment },
    { type: 'incident.updated', incident: { ...incident, status: 'dispatched', assignment_ids: [...incident.assignment_ids, assignmentId] } },
    { type: 'unit.updated', unit: { id: unit.id, status: 'en_route', heading, assignment_id: assignmentId } },
  ];
}

/** One step of straight-line travel. Returns the new position and whether the unit arrived. */
export function stepToward(from: { lat: number; lon: number }, to: { lat: number; lon: number }, meters: number) {
  const d = distanceM([from.lon, from.lat], [to.lon, to.lat]);
  if (d <= meters) return { position: { lat: to.lat, lon: to.lon }, arrived: true };
  const f = meters / d;
  return { position: { lat: from.lat + (to.lat - from.lat) * f, lon: from.lon + (to.lon - from.lon) * f }, arrived: false };
}
