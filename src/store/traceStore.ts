import { create } from 'zustand';
import type { City, Workplan, WorkplanPhase } from '../types';

interface TraceState {
  workplan: Workplan | null;
  isRunning: boolean;
  currentPhase: string | null;
  logs: string[];
  startSession: (city: City) => void;
  startPhase: (name: string, tasks: string[]) => void;
  log: (message: string) => void;
  completePhase: (name: string, durationMs: number) => void;
  failPhase: (name: string) => void;
  finalise: () => void;
  reset: () => void;
}

const stamp = () => new Date().toLocaleTimeString('en-GB', { hour12: false });
const MAX_LINES = 600;
const cap = (l: string[]) => (l.length > MAX_LINES ? l.slice(l.length - MAX_LINES) : l);

export const useTraceStore = create<TraceState>((set) => ({
  workplan: null,
  isRunning: false,
  currentPhase: null,
  logs: [],

  startSession: (city) => {
    const sessionId = `ciro-${city}-${Date.now()}`;
    set({
      workplan: {
        sessionId,
        city,
        startedAt: new Date().toISOString(),
        phases: [],
        summary: {
          crisisesDetected: 0,
          actionsExecuted: 0,
          actionsRecovered: 0,
          falseAlarms: 0,
          totalCostPKR: 0,
          totalLatencyMs: 0,
        },
      },
      isRunning: true,
      // Keep the lines already streamed in (the call and transcript events arrive before the agents start).
      currentPhase: null,
    });
  },

  startPhase: (name, tasks) => {
    const ts = stamp();
    const phase: WorkplanPhase = {
      name,
      tasks,
      status: 'running',
      logs: [],
    };
    set((state) => ({
      workplan: state.workplan
        ? { ...state.workplan, phases: [...state.workplan.phases, phase] }
        : state.workplan,
      currentPhase: name,
      logs: [...state.logs, `[${ts}] ▶ ${name}`],
    }));
  },

  log: (message) => {
    const ts = stamp();
    set((state) => {
      const phases = state.workplan?.phases ? [...state.workplan.phases] : [];
      const lastPhase = phases[phases.length - 1];
      if (lastPhase) {
        phases[phases.length - 1] = {
          ...lastPhase,
          logs: [...lastPhase.logs, message],
        };
      }
      return {
        logs: cap([...state.logs, `[${ts}]   ${message}`]),
        workplan: state.workplan ? { ...state.workplan, phases } : state.workplan,
      };
    });
  },

  completePhase: (name, durationMs) => {
    const ts = stamp();
    set((state) => {
      const phases = state.workplan?.phases.map((p) =>
        p.name === name ? { ...p, status: 'complete' as const, durationMs } : p
      ) ?? [];
      return {
        workplan: state.workplan ? { ...state.workplan, phases } : state.workplan,
        currentPhase: null,
        logs: [...state.logs, `[${ts}] ✓ ${name} (${durationMs}ms)`],
      };
    });
  },

  failPhase: (name) => {
    const ts = stamp();
    set((state) => {
      const phases = state.workplan?.phases.map((p) =>
        p.name === name ? { ...p, status: 'failed' as const } : p
      ) ?? [];
      return {
        workplan: state.workplan ? { ...state.workplan, phases } : state.workplan,
        currentPhase: null,
        logs: [...state.logs, `[${ts}] ✗ ${name} FAILED`],
      };
    });
  },

  finalise: () => {
    const ts = stamp();
    set((state) => ({
      workplan: state.workplan
        ? { ...state.workplan, completedAt: new Date().toISOString() }
        : state.workplan,
      isRunning: false,
      logs: [...state.logs, `[${ts}] ═══ Pipeline Complete ═══`],
    }));
  },

  reset: () => set({ workplan: null, isRunning: false, currentPhase: null, logs: [] }),
}));
