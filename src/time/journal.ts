// A wall clock journal of every ops event the console applied. It is the base for the past view and the event log.
import { create } from 'zustand';
import { initialOpsState, opsReducer, type OpsState } from '../ops/reducer';
import type { OpsEvent } from '../ops/types';
import { useTraceStore } from '../store/traceStore';

export type JournalMode = 'apply' | 'local' | 'reset';
export interface JournalEntry {
  n: number;
  wall: number;
  mode: JournalMode;
  ev?: Record<string, unknown>;
}

export const MAX_ENTRIES = 20000;
let entries: JournalEntry[] = [];
let viewing = false;

export const useJournalStore = create<{ count: number; startedAt: number }>(() => ({ count: 0, startedAt: Date.now() }));

export const getEntries = (): JournalEntry[] => entries;
export const isViewing = (): boolean => viewing;
export const setViewing = (v: boolean): void => { viewing = v; };

export function record(mode: JournalMode, ev?: Record<string, unknown>, wall: number = Date.now()): void {
  if (entries.length >= MAX_ENTRIES) return;
  entries.push({ n: entries.length + 1, wall, mode, ev });
  useJournalStore.setState({ count: entries.length });
  // Every backend event also streams into the Agent trace drawer, except the constant unit position updates and the word by word transcript partials (the final transcript is kept).
  if (mode !== 'reset' && ev && ev.type !== 'unit.updated' && ev.type !== 'call.transcript.partial') {
    try { useTraceStore.getState().log(`[Backend] ${String(ev.type)}  ${describe({ n: 0, wall, mode, ev })}`.trimEnd()); } catch { /* the trace is a convenience */ }
  }
}

export function clearJournal(): void {
  entries = [];
  viewing = false;
  useJournalStore.setState({ count: 0, startedAt: Date.now() });
}

/** The ops state as it stood at wall time t. Local events keep the cursor where it was, the same as the live store does. */
export function replayTo(list: JournalEntry[], t: number): OpsState {
  let s: OpsState = initialOpsState;
  for (const e of list) {
    if (e.wall > t) break;
    if (e.mode === 'reset') { s = initialOpsState; continue; }
    if (!e.ev) continue;
    if (e.mode === 'apply') { s = opsReducer(s, e.ev as unknown as OpsEvent); continue; }
    const ev = { ...e.ev, seq: s.lastSeq + 1, at: new Date(e.wall).toISOString() } as unknown as OpsEvent;
    const next = opsReducer(s, ev);
    s = { ...next, lastSeq: s.lastSeq, gap: s.gap };
  }
  return s;
}

/** One readable line for the event log. */
export function describe(e: JournalEntry): string {
  if (e.mode === 'reset') return 'Console reset';
  const ev = e.ev ?? {};
  const bits: string[] = [];
  const inc = ev.incident as { type?: string; address_text?: string } | undefined;
  if (inc?.type) bits.push(`${inc.type}${inc.address_text ? ` at ${inc.address_text}` : ''}`);
  const asg = ev.assignment as { unit_id?: string; incident_id?: string; eta_s?: number } | undefined;
  if (asg?.unit_id) bits.push(`${asg.unit_id} to ${asg.incident_id ?? 'incident'}${asg.eta_s != null ? `, ETA ${Math.round(asg.eta_s / 60)} min` : ''}`);
  const unit = ev.unit as { callsign?: string; id?: string; status?: string } | undefined;
  if (unit?.id) bits.push(`${unit.callsign ?? unit.id} ${unit.status ?? ''}`.trim());
  if (typeof ev.text === 'string') bits.push(ev.text.slice(0, 80));
  return bits.join(', ');
}

const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function toCsv(list: JournalEntry[]): string {
  const rows = list.map((e) => [new Date(e.wall).toISOString(), e.mode, String(e.ev?.type ?? 'reset'), describe(e)].map(esc).join(','));
  return ['time,mode,event,detail', ...rows].join('\n');
}

export function toJson(list: JournalEntry[]): string {
  return JSON.stringify(list.map((e) => ({ time: new Date(e.wall).toISOString(), mode: e.mode, event: e.ev?.type ?? 'reset', detail: describe(e), data: e.ev })), null, 2);
}
