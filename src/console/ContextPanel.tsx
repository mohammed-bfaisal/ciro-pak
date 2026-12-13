import { X } from 'lucide-react';
import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { useCityStore } from '../store/cityStore';
import { useConsoleStore, type PanelTab } from './consoleStore';
import { useSimStore } from './simStore';
import { Bar, ResponseTimeChart, SeverityDial, UnitStatusChart } from './Charts';
import { CameraTab } from './CameraTab';
import { ReviewBar } from './ReviewBar';
import { RouteSummaryCard } from './RouteSummaryCard';
import { formatClock } from './format';
import { priorityOf, titleOf, TYPE_LABEL } from './incidents';
import { INCIDENT_COLORS } from './theme';

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'camera', label: 'Camera' },
  { id: 'units', label: 'Units' },
  { id: 'log', label: 'Log' },
];

const pct = (n: number) => `${Math.round(n * (n <= 1 ? 100 : 1))}%`;

function Field({ label, value, confidence }: { label: string; value: string; confidence?: number }) {
  const low = confidence !== undefined && confidence < 0.6;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-white/5 py-1.5 text-xs">
      <span className="text-neutral-500">{label}</span>
      <span className="text-right text-neutral-100">
        {value}
        {confidence !== undefined && (
          <span className={`ml-2 font-mono text-[11px] ${low ? 'text-amber-400' : 'text-neutral-500'}`} title="Extraction confidence">{pct(confidence)}</span>
        )}
      </span>
    </div>
  );
}

/** Right-hand panel for the selected incident, 380 px on desktop (spec 11.4). */
export function ContextPanel({ className = '' }: { className?: string }) {
  const city = useCityStore((s) => s.city);
  const id = useConsoleStore((s) => s.selectedIncidentId);
  const tab = useConsoleStore((s) => s.panelTab);
  const setTab = useConsoleStore((s) => s.setPanelTab);
  const clear = useConsoleStore((s) => s.clearSelection);
  const incident = useOpsStore((s) => (id ? s.incidents[id] : undefined));
  const assignments = useOpsStore((s) => s.assignments);
  const units = useOpsStore((s) => s.units);
  const verdicts = useOpsStore((s) => s.verdicts);
  const suggestions = useOpsStore((s) => s.suggestions);

  const plan = useSimStore((s) => (id ? s.plans[id] : undefined));
  const mine = useMemo(() => Object.values(assignments).filter((a) => a.incident_id === id), [assignments, id]);
  const myVerdicts = useMemo(() => Object.values(verdicts).filter((v) => v.incident_id === id), [verdicts, id]);
  const mySuggestions = useMemo(
    () => Object.values(suggestions).filter((s) => s.status === 'open' && (s.payload as { incident_id?: string }).incident_id === id),
    [suggestions, id],
  );

  if (!incident) return null;
  const color = INCIDENT_COLORS[incident.type] ?? INCIDENT_COLORS.unknown;
  const fields = Object.entries(incident.extracted ?? {});

  return (
    <section className={`flex flex-col ${className}`} aria-label="Incident details">
      <div className="flex items-start gap-2 border-b border-white/10 p-3">
        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-neutral-100">{titleOf(incident)}</h2>
          <p className="text-[11px] uppercase tracking-wider text-neutral-500">
            {TYPE_LABEL[incident.type]} · {incident.status.replace('_', ' ')} · priority {priorityOf(incident)}
          </p>
        </div>
        <button type="button" onClick={clear} aria-label="Close details" className="rounded-md p-1 text-neutral-400 hover:bg-white/10">
          <X size={16} />
        </button>
      </div>

      <div role="tablist" className="flex border-b border-white/10 text-xs">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 px-2 py-2 font-medium ${tab === t.id ? 'border-b-2 border-amber-500 text-amber-400' : 'text-neutral-400 hover:text-neutral-200'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400" tabIndex={0} aria-label="Incident details">
        {tab === 'overview' && (
          <div>
            {id && <ReviewBar incidentId={id} />}
            {id && <RouteSummaryCard incidentId={id} />}
            <div className="mb-3 flex items-center gap-3 rounded-lg bg-[#111] p-2">
              <SeverityDial severity={incident.severity ?? 'medium'} priority={priorityOf(incident)} />
              <div className="min-w-0 flex-1">
                {incident.credibility !== undefined && <Bar label="Credibility" value={incident.credibility <= 1 ? incident.credibility : incident.credibility / 100} color="#60a5fa" />}
                {incident.location_confidence !== undefined && <Bar label="Location confidence" value={incident.location_confidence} color="#a78bfa" />}
                <Bar label="Units assigned" value={Math.min(1, mine.length / 3)} color="#34d399" text={String(mine.length)} />
              </div>
            </div>
            <p className="mb-1 text-[11px] uppercase tracking-wider text-neutral-500">Response times</p>
            <div className="mb-3"><ResponseTimeChart incidentId={id ?? ""} /></div>
            <p className="mb-1 text-[11px] uppercase tracking-wider text-neutral-500">Fleet right now</p>
            <div className="mb-3"><UnitStatusChart /></div>
            <Field label="Severity" value={incident.severity ?? 'medium'} />
            {incident.credibility !== undefined && <Field label="Credibility" value={pct(incident.credibility)} />}
            {incident.location && <Field label="Location" value={`${incident.location.lat.toFixed(4)}, ${incident.location.lon.toFixed(4)}`} confidence={incident.location_confidence} />}
            {fields.map(([k, f]) => (
              <Field key={k} label={k.replace(/_/g, ' ')} value={f.value} confidence={f.confidence} />
            ))}
            {fields.length === 0 && <p className="py-3 text-xs text-neutral-500">No extracted details yet.</p>}
            {mySuggestions.length > 0 && (
              <div className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Suggested</p>
                {mySuggestions.map((s) => (
                  <p key={s.id} className="mt-1 text-xs text-neutral-200">{s.reason} <span className="font-mono text-neutral-500">{pct(s.confidence)}</span></p>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'camera' && (
          <>
            <CameraTab incident={incident} city={city} />
            {myVerdicts.length > 0 && (
              <div className="mt-3 space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Earlier checks</p>
                {myVerdicts.map((v) => (
                  <div key={v.id} className="rounded-md border border-white/10 bg-[#111] p-2 text-xs">
                    <div className="flex justify-between"><span className="font-semibold text-neutral-100">{v.camera_id}</span><span className="font-mono text-neutral-500">{v.method}</span></div>
                    <p className="mt-1 text-neutral-300">{v.labels.length ? v.labels.join(', ') : 'Nothing detected'}{v.confidence !== undefined && <span className="ml-2 font-mono text-neutral-500">{pct(v.confidence)}</span>}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'units' && (
          <div className="space-y-2">
            {plan && (
              plan.trace?.length ? <AgentTrace plan={plan} /> : (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Auto response, {plan.mode === 'agents' ? 'agents' : 'rules'}</p>
                {plan.log.map((l, i) => <p key={i} className="mt-1 text-[11px] text-neutral-300">{l}</p>)}
              </div>)
            )}
            {mine.length === 0 && !plan && <p className="text-xs text-neutral-500">No units sent yet. Drag one from the tray onto the incident.</p>}
            {mine.map((a) => {
              const u = units[a.unit_id];
              return (
                <div key={a.id} className="flex items-center justify-between rounded-md border border-white/10 bg-[#111] px-2 py-1.5 text-xs">
                  <span className="font-semibold text-neutral-100">{u?.callsign ?? a.unit_id}</span>
                  <span className="text-neutral-400">{u?.status?.replace('_', ' ') ?? 'assigned'}</span>
                  <span className="font-mono tabular-nums text-neutral-300">ETA {formatClock(a.eta_s)}</span>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'log' && (
          <ol className="space-y-1 text-xs text-neutral-300">
            <li>Created {incident.created_at.slice(11, 19)}</li>
            {mine.map((a) => <li key={a.id}>Unit {units[a.unit_id]?.callsign ?? a.unit_id} sent {a.confirmed_at.slice(11, 19)} by {a.created_by}</li>)}
            {myVerdicts.map((v) => <li key={v.id}>Camera {v.camera_id} {v.created_at.slice(11, 19)}</li>)}
          </ol>
        )}
      </div>
    </section>
  );
}

const KIND: Record<string, { label: string; cls: string }> = {
  start: { label: 'LEAD', cls: 'text-sky-400' },
  spawn: { label: 'SPAWN', cls: 'text-fuchsia-400' },
  report: { label: 'REPORT', cls: 'text-teal-300' },
  think: { label: 'THINK', cls: 'text-neutral-400' },
  tool: { label: 'TOOL', cls: 'text-violet-400' },
  result: { label: 'SEES', cls: 'text-neutral-500' },
  dispatch: { label: 'SEND', cls: 'text-emerald-400' },
  refused: { label: 'REFUSED', cls: 'text-orange-400' },
  flag: { label: 'FLAG', cls: 'text-red-400' },
  verify: { label: 'CHECK', cls: 'text-amber-400' },
  done: { label: 'DONE', cls: 'text-sky-300' },
  fallback: { label: 'BACKUP', cls: 'text-neutral-400' },
};
const AGENT_CLS = (a?: string) => !a || a === 'commander' ? 'border-sky-500/50 text-sky-300' : a === 'intel' ? 'border-teal-500/50 text-teal-300'
  : a === 'verifier' ? 'border-amber-500/50 text-amber-300' : 'border-fuchsia-500/50 text-fuchsia-300';
const agentLabel = (a?: string) => !a || a === 'commander' ? 'Commander' : a === 'intel' ? 'Intel' : a === 'verifier' ? 'Verifier'
  : a.startsWith('specialist:') ? a.slice(11).replace('_', ' ') : a;

/** Live trace of the agent team. One chip per agent at the top, then every step tagged with the agent that took it. */
function AgentTrace({ plan }: { plan: { trace?: { kind: string; text: string; why?: string; agent?: string }[]; engine?: string } }) {
  const lines = plan.trace ?? [];
  const finished = lines.some((l) => l.kind === 'done' || l.kind === 'fallback');
  const working = plan.engine === 'commander' && !finished;
  const team: { agent: string; done: boolean }[] = [];
  for (const l of lines) {
    const a = l.agent ?? 'commander';
    if (!team.some((t) => t.agent === a)) team.push({ agent: a, done: false });
    if (l.kind === 'report' || l.kind === 'verify') team.find((t) => t.agent === a)!.done = true;
  }
  if (finished) team.forEach((t) => { t.done = true; });
  return (
    <div className="rounded-md border border-sky-500/40 bg-sky-500/5 p-2" aria-live="polite">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Agent team</p>
        {working && <span className="flex items-center gap-1 text-[10px] text-sky-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />working</span>}
      </div>
      {team.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {team.map((t) => (
            <span key={t.agent} className={`flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px] capitalize ${AGENT_CLS(t.agent)}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${t.done ? 'bg-emerald-400' : 'animate-pulse bg-current'}`} />{agentLabel(t.agent)}
            </span>
          ))}
        </div>
      )}
      <ol className="mt-1.5 space-y-1">
        {lines.map((l, i) => {
          const k = KIND[l.kind] ?? KIND.think;
          const sub = l.agent && l.agent !== 'commander';
          return (
            <li key={i} className={`grid grid-cols-[52px_1fr] gap-1 text-[11px] leading-snug ${sub ? 'ml-2 border-l border-white/10 pl-1.5' : ''}`}>
              <span className={`font-mono text-[9px] font-bold tracking-wider ${k.cls}`}>{k.label}</span>
              <span className={l.kind === 'result' ? 'text-neutral-400' : 'text-neutral-200'}>
                {sub && <span className={`mr-1 text-[9px] font-semibold uppercase ${AGENT_CLS(l.agent).split(' ')[1]}`}>{agentLabel(l.agent)}</span>}
                {l.text}{l.why && <span className="block text-neutral-500 italic">{l.why}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
