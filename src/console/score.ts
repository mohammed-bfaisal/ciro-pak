// Training score F-09 and after-action rows (spec 10.7, 11.9, T-39). Pure, no React.
import type { Assignment, Incident, Suggestion, UnitType } from '../ops/types';
import { deadlineWindowMs, needChips, priorityOf, TYPE_LABEL } from './incidents';

export const K_FULL = 1.0;
export const K_PRIMARY = 0.6;
export const K_OTHER = 0.2;
export const DISMISSED_REAL = -50;
export const DISMISSED_FALSE = 20;

/** 1.0 when every need is filled, 0.6 when only the primary need is, 0.2 otherwise. */
export function kMix(incident: Incident, assignedTypes: UnitType[]): number {
  const chips = needChips(incident, assignedTypes);
  if (chips.length && chips.every((c) => c.filled)) return K_FULL;
  if (chips.some((c) => c.primary && c.filled)) return K_PRIMARY;
  return K_OTHER;
}

export interface ScoreInput {
  incident: Incident;
  /** Seconds from the incident being created to the first correct unit being sent. Undefined when none was sent. */
  dispatchSeconds?: number;
  assignedTypes: UnitType[];
  /** True when the scenario marks this call as a false alarm. Unknown means treated as real. */
  falseCall?: boolean;
}

/** F-09. score = P/100 * 100 * max(0, 1 - t / (2 T)) * kmix. Dismissals score a flat value instead. */
export function scoreIncident(i: ScoreInput): number {
  if (i.incident.status === 'dismissed') return i.falseCall ? DISMISSED_FALSE : DISMISSED_REAL;
  if (i.dispatchSeconds === undefined) return 0;
  const T = deadlineWindowMs(i.incident) / 1000;
  if (T <= 0) return 0;
  const timeFactor = Math.max(0, 1 - i.dispatchSeconds / (2 * T));
  return Math.round(((priorityOf(i.incident) / 100) * 100 * timeFactor * kMix(i.incident, i.assignedTypes)) * 10) / 10;
}

export interface ReportRow {
  incidentId: string;
  title: string;
  priority: number;
  dispatchSeconds?: number;
  windowSeconds: number;
  units: string[];
  operatorChoices: number;
  aiSuggested: number;
  aiAccepted: number;
  aiRejected: number;
  score: number;
  note: string;
}

export interface ReportInput {
  incidents: Incident[];
  assignments: Assignment[];
  suggestions: Suggestion[];
  unitTypeOf: (unitId: string) => UnitType | undefined;
  callsignOf: (unitId: string) => string;
  falseCalls?: Set<string>;
}

export function buildRows(r: ReportInput): ReportRow[] {
  return [...r.incidents].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).map((inc) => {
    const mine = r.assignments.filter((a) => a.incident_id === inc.id).sort((a, b) => Date.parse(a.confirmed_at) - Date.parse(b.confirmed_at));
    const types = mine.map((a) => r.unitTypeOf(a.unit_id)).filter((t): t is UnitType => !!t);
    const first = mine[0];
    const dispatchSeconds = first ? Math.max(0, (Date.parse(first.confirmed_at) - Date.parse(inc.created_at)) / 1000) : undefined;
    const sug = r.suggestions.filter((s) => (s.payload as { incident_id?: string }).incident_id === inc.id);
    const accepted = sug.filter((s) => s.status === 'accepted' || s.status === 'edited').length;
    const rejected = sug.filter((s) => s.status === 'rejected').length;
    const score = scoreIncident({ incident: inc, dispatchSeconds, assignedTypes: types, falseCall: r.falseCalls?.has(inc.id) });
    const window = deadlineWindowMs(inc) / 1000;
    let note = 'Handled within the window.';
    if (inc.status === 'dismissed') note = r.falseCalls?.has(inc.id) ? 'Correctly dismissed a false call.' : 'Dismissed an incident that was real.';
    else if (dispatchSeconds === undefined) note = 'No unit was sent.';
    else if (dispatchSeconds > window) note = 'The first unit left after the deadline.';
    else if (kMix(inc, types) < K_FULL) note = 'Unit mix was incomplete.';
    return {
      incidentId: inc.id, title: TYPE_LABEL[inc.type] ?? 'Incident', priority: priorityOf(inc), dispatchSeconds, windowSeconds: window,
      units: mine.map((a) => r.callsignOf(a.unit_id)), operatorChoices: mine.filter((a) => a.created_by === 'operator').length,
      aiSuggested: sug.length, aiAccepted: accepted, aiRejected: rejected, score, note,
    };
  });
}

export function totalScore(rows: ReportRow[]): number {
  return Math.round(rows.reduce((s, r) => s + r.score, 0) * 10) / 10;
}

/** Three plain coaching lines from rules. The AG-9 model coach (T-42) can replace these later. */
export function coachingLines(rows: ReportRow[]): string[] {
  const lines: string[] = [];
  const late = rows.filter((r) => r.dispatchSeconds !== undefined && r.dispatchSeconds > r.windowSeconds);
  const unsent = rows.filter((r) => r.dispatchSeconds === undefined && r.score <= 0);
  const timed = rows.filter((r) => r.dispatchSeconds !== undefined);
  const median = timed.length ? [...timed].map((r) => r.dispatchSeconds as number).sort((a, b) => a - b)[Math.floor(timed.length / 2)] : undefined;
  if (late.length) lines.push(`${late.length} incident${late.length > 1 ? 's' : ''} got a first unit after the deadline. Start with the card that has the ring closest to empty.`);
  else if (median !== undefined) lines.push(`Your median time to first dispatch was ${Math.round(median)} seconds. Keep sending the primary unit first.`);
  if (unsent.length) lines.push(`${unsent.length} incident${unsent.length > 1 ? 's' : ''} never got a unit. Check the queue before the shift ends.`);
  const rej = rows.reduce((s, r) => s + r.aiRejected, 0), acc = rows.reduce((s, r) => s + r.aiAccepted, 0);
  if (acc + rej > 0) lines.push(rej > acc ? 'You overrode most suggestions. Read the reason line before rejecting, it names the closest free unit.' : 'You took most suggestions. Keep checking the reason line, the AI is a guess and you decide.');
  const partial = rows.filter((r) => r.note === 'Unit mix was incomplete.').length;
  if (partial) lines.push(`${partial} incident${partial > 1 ? 's' : ''} had an incomplete unit mix. Fill the empty chips on the card.`);
  const filler = ['Press D to accept the top suggestion when you agree. It is the fastest path.', 'Dispatch first, refine after. A late perfect answer scores less than an early good one.', 'Watch the pressure number. When it climbs, send the primary unit and move on.'];
  for (const f of filler) { if (lines.length >= 3) break; lines.push(f); }
  return lines.slice(0, 3);
}
