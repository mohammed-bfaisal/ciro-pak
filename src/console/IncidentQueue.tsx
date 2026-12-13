import { useSimStore } from './simStore';
import { triggerScenario } from './sim';
import { useEffect, useMemo, useState } from 'react';
import { useOpsStore } from '../ops/opsStore';
import type { FeedMode } from '../ops/useOpsFeed';
import type { UnitType } from '../ops/types';
import { useConsoleStore } from './consoleStore';
import { useDispatch } from './useDispatch';
import { formatClock } from './format';
import { agentStatus } from './agentStatus';
import { deadlineMs, isUrgent, needChips, priorityOf, remainingFraction, sortQueue, titleOf, TYPE_LABEL } from './incidents';
import { INCIDENT_COLORS, UNIT_COLORS } from './theme';

const UNIT_SHORT: Record<UnitType, string> = {
  ambulance: 'AMB', fire_truck: 'FIRE', rescue_team: 'RESC', police_unit: 'POL', water_tanker: 'WTR', medical_outreach: 'MED',
};

/**
 * Event time is the clock. Between events it keeps moving with the wall clock, so deadline rings
 * count down smoothly even when the feed is quiet. Each new event re-anchors it.
 */
function useNowMs(anchorAt: string | null): number {
  const [, force] = useState(0);
  const wallAtAnchor = useMemo(() => Date.now(), [anchorAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return anchorAt ? Date.parse(anchorAt) + (Date.now() - wallAtAnchor) : 0;
}

function Ring({ fraction, urgent, color }: { fraction: number; urgent: boolean; color: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className={urgent ? 'animate-pulse' : ''}>
      <circle cx="12" cy="12" r={r} fill="none" stroke="#2a2a2a" strokeWidth="3" />
      <circle
        cx="12" cy="12" r={r} fill="none" stroke={urgent ? '#f87171' : color} strokeWidth="3" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} transform="rotate(-90 12 12)"
      />
    </svg>
  );
}

/** Left-hand queue, 320 px wide on desktop (spec 11.3). Highest priority first. */
export function IncidentQueue({ className = '', feed }: { className?: string; feed?: FeedMode }) {
  const incidents = useOpsStore((s) => s.incidents);
  const assignments = useOpsStore((s) => s.assignments);
  const units = useOpsStore((s) => s.units);
  const autoMode = useSimStore((s) => s.autoMode);
  const plans = useSimStore((s) => s.plans);
  const lastAt = useOpsStore((s) => s.lastAt);
  const selectedId = useConsoleStore((s) => s.selectedIncidentId);
  const select = useConsoleStore((s) => s.selectIncident);
  const nowMs = useNowMs(lastAt);
  const dispatch = useDispatch();
  const unitPick = useConsoleStore((s) => s.selectedUnitId);

  const queue = useMemo(() => sortQueue(Object.values(incidents)), [incidents]);

  if (queue.length === 0 && feed === 'connecting') {
    return (
      <aside className={`flex flex-row gap-2 p-2 md:flex-col ${className}`} aria-busy="true" aria-label="Loading incidents">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[74px] w-[260px] shrink-0 animate-pulse rounded-lg border border-white/5 bg-[#111] md:w-full" />
        ))}
      </aside>
    );
  }

  if (queue.length === 0) {
    return (
      <aside className={`flex flex-col items-center justify-center gap-2 p-4 text-center ${className}`} aria-label="Quiet shift">
        <p className="text-sm font-semibold text-neutral-200">Quiet shift</p>
        <p className="text-xs text-neutral-500">New calls and detections appear here the moment they arrive.</p>
        <div className="mt-2 w-full rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-left">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Try it</p>
          <p className="mt-1 text-xs text-neutral-300">Start an emergency. In Agents mode a team of Gemini agents triages it, compares real road routes and dispatches. Open the incident's Units tab to watch them work.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {([['fire', 'Building fire'], ['accident', 'Road accident'], ['medical', 'Medical emergency']] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => { useSimStore.getState().set({ autoMode: 'agents' }); const inc = triggerScenario(id); if (inc) setTimeout(() => { useConsoleStore.getState().selectIncident(inc); useConsoleStore.getState().setPanelTab('units'); }, 600); }}
                className="min-h-9 rounded-md border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-neutral-100 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
                {label}
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`flex flex-row gap-2 overflow-x-auto p-2 md:flex-col md:overflow-x-hidden md:overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ${className}`} aria-label="Incident queue" tabIndex={0}>
      {queue.map((inc) => {
        const color = INCIDENT_COLORS[inc.type] ?? INCIDENT_COLORS.unknown;
        const assigned = Object.values(assignments).filter((a) => a.incident_id === inc.id);
        const assignedTypes = assigned.map((a) => units[a.unit_id]?.type).filter(Boolean) as UnitType[];
        const chips = needChips(inc, assignedTypes);
        const urgent = isUrgent(inc, nowMs);
        const left = Math.max(0, (deadlineMs(inc) - nowMs) / 1000);
        const active = selectedId === inc.id;
        const working = agentStatus(autoMode, inc, assigned.length, plans[inc.id]);
        return (
          <button
            key={inc.id}
            type="button"
            onClick={() => {
              if (unitPick) { dispatch(unitPick, inc.id); return; }
              select(active ? null : inc.id);
              if (!active && inc.location) useSimStore.getState().set({ focus: { lat: inc.location.lat, lon: inc.location.lon, n: Date.now() } });
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const u = e.dataTransfer.getData('text/unit'); if (u) dispatch(u, inc.id); }}
            aria-pressed={active}
            className={`group flex w-[260px] shrink-0 flex-col gap-2 md:w-full md:shrink rounded-lg border bg-[#111] p-2.5 text-left transition-colors hover:bg-[#1a1a1a] ${
              active ? 'border-amber-500' : urgent ? 'border-red-400/70' : 'border-white/10'
            }`}
          >
            <div className="flex items-start gap-2">
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-label={TYPE_LABEL[inc.type]} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-neutral-100">{titleOf(inc)}</p>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">
                  {inc.severity ?? 'medium'} · priority {priorityOf(inc)}
                </p>
              </div>
              <div className="flex flex-col items-center">
                <Ring fraction={remainingFraction(inc, nowMs)} urgent={urgent} color={color} />
                <span className={`font-mono text-[11px] tabular-nums ${urgent ? 'text-red-300' : 'text-neutral-400'}`}>{formatClock(left)}</span>
              </div>
            </div>
            {working && (
              <p className="flex items-center gap-1.5 text-[11px] text-sky-300" role="status">
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400" />
                <span className="truncate"><span className="font-semibold">{working.who}</span> {working.text}</span>
              </p>
            )}
            <div className="flex flex-wrap gap-1" aria-label="Units needed">
              {chips.map((c, i) => (
                <span
                  key={i}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${c.filled ? 'text-[#080808]' : 'border border-dashed text-neutral-400'}`}
                  style={c.filled ? { background: UNIT_COLORS[c.unit] } : { borderColor: UNIT_COLORS[c.unit] }}
                >
                  {UNIT_SHORT[c.unit]}{c.primary ? '' : ''}
                </span>
              ))}
            </div>
          </button>
        );
      })}
    </aside>
  );
}
