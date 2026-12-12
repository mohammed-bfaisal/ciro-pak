// Pure helpers for the incident queue (spec 5.2, 11.3). No React here, so every rule is testable.
import type { Incident, IncidentType, Severity, UnitType } from '../ops/types';

export const TYPE_LABEL: Record<IncidentType, string> = {
  fire: 'Fire', flood: 'Flood', road_accident: 'Road accident', medical: 'Medical',
  heat_emergency: 'Heat emergency', building_collapse: 'Building collapse', power_outage: 'Power outage',
  crowd_unrest: 'Crowd unrest', disease_cluster: 'Disease cluster', unknown: 'Unknown',
};

const SEVERITY_WEIGHT: Record<Severity, number> = { low: 1, medium: 2, high: 3, critical: 4 };
const DEADLINE_S: Record<Severity, number> = { low: 1800, medium: 900, high: 480, critical: 240 };

/** Primary need, secondary needs and default counts for low, high and critical (ASSUMPTION priors, spec 5.2). */
const NEEDS: Record<IncidentType, { primary: UnitType; secondary: UnitType[]; counts: [number, number, number] }> = {
  fire: { primary: 'fire_truck', secondary: ['ambulance', 'police_unit'], counts: [1, 2, 4] },
  flood: { primary: 'rescue_team', secondary: ['water_tanker', 'police_unit'], counts: [1, 2, 3] },
  road_accident: { primary: 'ambulance', secondary: ['police_unit', 'rescue_team'], counts: [1, 2, 3] },
  medical: { primary: 'ambulance', secondary: [], counts: [1, 1, 2] },
  heat_emergency: { primary: 'medical_outreach', secondary: ['ambulance', 'water_tanker'], counts: [1, 2, 3] },
  building_collapse: { primary: 'rescue_team', secondary: ['fire_truck', 'ambulance'], counts: [2, 3, 5] },
  power_outage: { primary: 'rescue_team', secondary: ['fire_truck'], counts: [1, 1, 2] },
  crowd_unrest: { primary: 'police_unit', secondary: ['ambulance', 'medical_outreach'], counts: [1, 2, 4] },
  disease_cluster: { primary: 'medical_outreach', secondary: ['ambulance'], counts: [1, 1, 2] },
  unknown: { primary: 'rescue_team', secondary: ['police_unit'], counts: [1, 1, 2] },
};

export interface NeedChip { unit: UnitType; filled: boolean; primary: boolean }

/** One chip per unit the incident needs. Chips fill from the front as units are assigned. */
export function needChips(incident: Incident, assignedTypes: UnitType[]): NeedChip[] {
  const n = NEEDS[incident.type] ?? NEEDS.unknown;
  const sev = incident.severity ?? 'medium';
  const total = sev === 'low' ? n.counts[0] : sev === 'critical' ? n.counts[2] : n.counts[1];
  const wanted: UnitType[] = [n.primary];
  const cycle = n.secondary.length ? n.secondary : [n.primary];
  for (let i = 1; i < total; i += 1) wanted.push(cycle[(i - 1) % cycle.length]);
  const pool = [...assignedTypes];
  return wanted.map((unit, i) => {
    const at = pool.indexOf(unit);
    if (at >= 0) pool.splice(at, 1);
    return { unit, filled: at >= 0, primary: i === 0 };
  });
}

export function titleOf(i: Incident): string {
  const where = i.address_text ? `, ${i.address_text}` : '';
  return `${TYPE_LABEL[i.type] ?? 'Incident'}${where}`;
}

/** 0 to 100. Uses the server value when present. */
export function priorityOf(i: Incident): number {
  if (typeof i.priority === 'number') return Math.min(100, Math.max(0, i.priority));
  const sev = SEVERITY_WEIGHT[i.severity ?? 'medium'];
  const cred = i.credibility ?? 50;
  return Math.round(sev * 18 + cred * 0.28);
}

/** Epoch ms when the dispatch deadline falls. */
export function deadlineMs(i: Incident): number {
  if (i.deadline_at) return Date.parse(i.deadline_at);
  return Date.parse(i.created_at) + DEADLINE_S[i.severity ?? 'medium'] * 1000;
}

export function deadlineWindowMs(i: Incident): number {
  return deadlineMs(i) - Date.parse(i.created_at);
}

/** Fraction of the window left, 1 down to 0. */
export function remainingFraction(i: Incident, nowMs: number): number {
  const w = deadlineWindowMs(i);
  if (w <= 0) return 0;
  return Math.min(1, Math.max(0, (deadlineMs(i) - nowMs) / w));
}

/** FR-UI-003. Urgent when under 20 percent of the window is left and nothing has been sent. */
export function isUrgent(i: Incident, nowMs: number): boolean {
  if (i.status !== 'new' && i.status !== 'triaged') return false;
  return remainingFraction(i, nowMs) < 0.2;
}

export function isOpen(i: Incident): boolean {
  return i.status !== 'resolved' && i.status !== 'dismissed';
}

/** Highest priority first. Ties go to the older incident so the order is stable. */
export function sortQueue(list: Incident[]): Incident[] {
  return list.filter(isOpen).sort((a, b) => priorityOf(b) - priorityOf(a) || Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
}
