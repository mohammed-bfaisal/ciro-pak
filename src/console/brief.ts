// Local fallback for the situation brief (AG-8, spec 6.1). Rules only. Same shape as the server brief.
import type { Assignment, Incident, UnitDelta } from '../ops/types';
import { needChips, priorityOf, sortQueue, titleOf } from './incidents';

export interface Snapshot {
  open: number; critical: number; waiting: number; busy: number; fleet: number; unmet: number; required: number; meanPriority: number; top: string;
}

export function snapshot(incidents: Incident[], assignments: Assignment[], units: UnitDelta[]): Snapshot {
  const open = sortQueue(incidents);
  let unmet = 0, required = 0;
  for (const inc of open) {
    const types = assignments.filter((a) => a.incident_id === inc.id).map((a) => units.find((u) => u.id === a.unit_id)?.type).filter((t): t is NonNullable<typeof t> => !!t);
    const chips = needChips(inc, types);
    required += chips.length;
    unmet += chips.filter((c) => !c.filled).length;
  }
  const withUnit = new Set(assignments.map((a) => a.incident_id));
  return {
    open: open.length,
    critical: open.filter((i) => i.severity === 'critical').length,
    waiting: open.filter((i) => !withUnit.has(i.id)).length,
    busy: units.filter((u) => u.status === 'en_route' || u.status === 'on_scene').length,
    fleet: units.length,
    unmet, required,
    meanPriority: open.length ? open.reduce((s, i) => s + priorityOf(i), 0) / open.length : 0,
    top: open[0] ? titleOf(open[0]) : '',
  };
}

/** F-05. Pi = 50 D + 30 Pbar/100 + 20 B. */
export function pressure(s: Snapshot): number {
  const d = s.required ? s.unmet / s.required : 0;
  const b = s.fleet ? s.busy / s.fleet : 0;
  return Math.round((50 * d + 30 * (s.meanPriority / 100) + 20 * b) * 10) / 10;
}

export function ruleBrief(s: Snapshot): string[] {
  const p = pressure(s);
  if (s.open === 0) return ['Nothing is open right now.', `${s.busy} of ${s.fleet} units are busy.`, `City pressure is ${p}.`];
  const second = (s.waiting ? `${s.waiting} still waiting for a first unit.` : 'Every open incident has a unit on the way.') + (s.top ? ` Most urgent is ${s.top}.` : '');
  return [`${s.open} incident${s.open === 1 ? '' : 's'} open, ${s.critical} critical.`, second, `${s.busy} of ${s.fleet} units busy, city pressure ${p}.`];
}
