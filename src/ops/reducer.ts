// Pure reducer over OpsEvent (ADR-001, EC-03). No timers, no I/O, no randomness.
import type {
  Assignment, Brief, CallStub, Incident, OpsEvent, Shift, ShiftReport, Suggestion, UnitDelta, Verdict,
} from './types';

export interface CallState {
  stub: CallStub;
  partial: string;
  final?: { text: string; lang: string };
}

export interface OpsState {
  lastSeq: number;
  /** Timestamp of the newest event. The shift clock is lastAt minus shift.started_at. */
  lastAt: string | null;
  /** True when an event arrived with a seq gap. The client should refetch with `since`. */
  gap: boolean;
  shift: Shift | null;
  calls: Record<string, CallState>;
  incidents: Record<string, Incident>;
  suggestions: Record<string, Suggestion>;
  assignments: Record<string, Assignment>;
  units: Record<string, UnitDelta>;
  verdicts: Record<string, Verdict & { pending: boolean }>;
  brief: Brief | null;
  pressure: { value: number; trend: -1 | 0 | 1 };
  sources: Record<string, 'ok' | 'degraded' | 'down'>;
  report: ShiftReport | null;
}

export const initialOpsState: OpsState = {
  lastSeq: -1,
  lastAt: null,
  gap: false,
  shift: null,
  calls: {},
  incidents: {},
  suggestions: {},
  assignments: {},
  units: {},
  verdicts: {},
  brief: null,
  pressure: { value: 0, trend: 0 },
  sources: {},
  report: null,
};

export function opsReducer(state: OpsState, ev: OpsEvent): OpsState {
  // Replays and reconnects can resend events. Each seq applies once.
  if (ev.seq <= state.lastSeq) return state;
  const base: OpsState = { ...state, lastSeq: ev.seq, lastAt: ev.at, gap: state.lastSeq >= 0 && ev.seq > state.lastSeq + 1 ? true : state.gap };

  switch (ev.type) {
    case 'shift.started':
      // A new shift starts from a clean slate but keeps the sequence cursor.
      return { ...initialOpsState, lastSeq: ev.seq, lastAt: ev.at, shift: ev.shift };
    case 'call.received':
      return { ...base, calls: { ...base.calls, [ev.call.id]: { stub: ev.call, partial: '' } } };
    case 'call.transcript.partial': {
      const c = base.calls[ev.callId];
      if (!c) return base;
      return { ...base, calls: { ...base.calls, [ev.callId]: { ...c, partial: ev.text } } };
    }
    case 'call.transcript.final': {
      const c = base.calls[ev.callId];
      if (!c) return base;
      return { ...base, calls: { ...base.calls, [ev.callId]: { ...c, partial: '', final: { text: ev.text, lang: ev.lang } } } };
    }
    case 'incident.created':
    case 'incident.updated':
      return { ...base, incidents: { ...base.incidents, [ev.incident.id]: ev.incident } };
    case 'suggestion.created':
    case 'suggestion.resolved':
      return { ...base, suggestions: { ...base.suggestions, [ev.suggestion.id]: ev.suggestion } };
    case 'assignment.created':
      return { ...base, assignments: { ...base.assignments, [ev.assignment.id]: ev.assignment } };
    case 'assignment.cleared': {
      const { [ev.assignment.id]: _gone, ...rest } = base.assignments;
      return { ...base, assignments: rest };
    }
    case 'unit.updated': {
      const prev = base.units[ev.unit.id];
      return { ...base, units: { ...base.units, [ev.unit.id]: { ...prev, ...ev.unit } } };
    }
    case 'verdict.pending':
      return { ...base, verdicts: { ...base.verdicts, [ev.verdict.id]: { ...ev.verdict, pending: true } } };
    case 'verdict.ready':
      return { ...base, verdicts: { ...base.verdicts, [ev.verdict.id]: { ...ev.verdict, pending: false } } };
    case 'brief.updated':
      return { ...base, brief: ev.brief };
    case 'pressure.updated':
      return { ...base, pressure: { value: ev.value, trend: ev.trend } };
    case 'source.health':
      return { ...base, sources: { ...base.sources, [ev.source]: ev.status } };
    case 'shift.ended':
      return { ...base, report: ev.report };
    default: {
      const _exhaustive: never = ev;
      return _exhaustive;
    }
  }
}
