import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { INCIDENT_COLORS } from './theme';

const SEV: Record<string, number> = { low: 0.25, medium: 0.5, high: 0.75, critical: 1 };
const SEV_COLOR: Record<string, string> = { low: '#34d399', medium: '#f59e0b', high: '#fb923c', critical: '#ef4444' };
const UNIT_STATES = [
  { k: 'available', label: 'Free', c: '#34d399' },
  { k: 'en_route', label: 'En route', c: '#f59e0b' },
  { k: 'on_scene', label: 'On scene', c: '#60a5fa' },
  { k: 'returning', label: 'Back', c: '#a3a3a3' },
];

/** Half dial for severity with the priority number inside. */
export function SeverityDial({ severity, priority }: { severity: string; priority: number }) {
  const pct = SEV[severity] ?? 0.5, color = SEV_COLOR[severity] ?? '#f59e0b';
  const r = 38, circ = Math.PI * r;
  return (
    <svg width="104" height="64" viewBox="0 0 104 64" role="img" aria-label={`Severity ${severity}`}>
      <path d="M14 56 A38 38 0 0 1 90 56" fill="none" stroke="#262626" strokeWidth="9" strokeLinecap="round" />
      <path d="M14 56 A38 38 0 0 1 90 56" fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${circ * pct} ${circ}`} />
      <text x="52" y="50" textAnchor="middle" fontSize="18" fontWeight="700" fill="#f5f5f5">{Math.round(priority)}</text>
      <text x="52" y="62" textAnchor="middle" fontSize="8" fill="#a3a3a3" style={{ textTransform: 'uppercase' }}>{severity}</text>
    </svg>
  );
}

export function Bar({ label, value, color, text }: { label: string; value: number; color: string; text?: string }) {
  return (
    <div className="mb-1.5">
      <div className="mb-0.5 flex justify-between text-[11px]"><span className="text-neutral-400">{label}</span><span className="font-mono text-neutral-200">{text ?? `${Math.round(value * 100)}%`}</span></div>
      <div className="h-1.5 overflow-hidden rounded bg-[#222]"><div className="h-full rounded" style={{ width: `${Math.max(2, Math.min(1, value) * 100)}%`, background: color }} /></div>
    </div>
  );
}

/** Stacked bar of what every unit is doing right now. */
export function UnitStatusChart() {
  const units = useOpsStore((s) => s.units);
  const list = useMemo(() => Object.values(units), [units]);
  const total = Math.max(1, list.length);
  const n = (k: string) => list.filter((u) => (u.status ?? 'available') === k).length;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded bg-[#222]" role="img" aria-label="Unit status mix">
        {UNIT_STATES.map((s) => <div key={s.k} style={{ width: `${(n(s.k) / total) * 100}%`, background: s.c }} />)}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-neutral-400">
        {UNIT_STATES.map((s) => <span key={s.k}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: s.c }} />{s.label} {n(s.k)}</span>)}
      </div>
    </div>
  );
}

/** One bar per incident, longest is the highest priority. */
export function PriorityChart() {
  const incidents = useOpsStore((s) => s.incidents);
  const rows = useMemo(() => Object.values(incidents).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)).slice(0, 8), [incidents]);
  if (!rows.length) return <p className="text-xs text-neutral-500">No incidents yet.</p>;
  return <div>{rows.map((i) => <Bar key={i.id} label={(i.extracted?.type?.value ?? i.type).replace('_', ' ') + (i.address_text ? ', ' + i.address_text.split(',')[0] : '')} value={(i.priority ?? 0) / 100} color={INCIDENT_COLORS[i.type] ?? INCIDENT_COLORS.unknown} text={String(Math.round(i.priority ?? 0))} />)}</div>;
}

/** Donut of incident types. */
export function TypeMixChart() {
  const incidents = useOpsStore((s) => s.incidents);
  const counts = useMemo(() => { const m: Record<string, number> = {}; Object.values(incidents).forEach((i) => { m[i.type] = (m[i.type] ?? 0) + 1; }); return Object.entries(m); }, [incidents]);
  const total = counts.reduce((a, [, v]) => a + v, 0);
  if (!total) return <p className="text-xs text-neutral-500">No incidents yet.</p>;
  const r = 28, circ = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="flex items-center gap-3">
      <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label="Incident types">
        <g transform="rotate(-90 38 38)">
          {counts.map(([t, v]) => { const len = (v / total) * circ; const el = <circle key={t} cx="38" cy="38" r={r} fill="none" stroke={INCIDENT_COLORS[t as keyof typeof INCIDENT_COLORS] ?? '#888'} strokeWidth="11" strokeDasharray={`${len} ${circ - len}`} strokeDashoffset={-off} />; off += len; return el; })}
        </g>
        <text x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="700" fill="#f5f5f5">{total}</text>
      </svg>
      <div className="text-[11px] text-neutral-400">{counts.map(([t, v]) => <div key={t}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: INCIDENT_COLORS[t as keyof typeof INCIDENT_COLORS] ?? '#888' }} />{t.replace('_', ' ')} {v}</div>)}</div>
    </div>
  );
}

const ETA_TARGET_S = 480;

/** Per-incident response times. One bar per assigned unit, the marker is the 8 minute target. */
export function ResponseTimeChart({ incidentId }: { incidentId: string }) {
  const assignments = useOpsStore((s) => s.assignments);
  const units = useOpsStore((s) => s.units);
  const rows = useMemo(() => Object.values(assignments).filter((a) => a.incident_id === incidentId), [assignments, incidentId]);
  if (!rows.length) return <p className="text-xs text-neutral-500">No units dispatched yet.</p>;
  const worst = Math.max(...rows.map((a) => a.eta_s));
  const avg = rows.reduce((t, a) => t + a.eta_s, 0) / rows.length;
  const max = Math.max(ETA_TARGET_S * 1.5, worst);
  return (
    <div>
      {rows.map((a) => (
        <div key={a.id} className="mb-1.5">
          <div className="mb-0.5 flex justify-between text-[11px]"><span className="text-neutral-400">{units[a.unit_id]?.callsign ?? a.unit_id}</span><span className="font-mono text-neutral-200">{Math.round(a.eta_s / 60)} min</span></div>
          <div className="relative h-1.5 rounded bg-[#222]">
            <div className="h-full rounded" style={{ width: `${Math.max(3, (a.eta_s / max) * 100)}%`, background: a.eta_s <= ETA_TARGET_S ? '#34d399' : '#fb923c' }} />
            <div className="absolute top-[-2px] h-2.5 w-px bg-white/70" style={{ left: `${(ETA_TARGET_S / max) * 100}%` }} />
          </div>
        </div>
      ))}
      <p className="mt-1 text-[11px] text-neutral-500">Average {Math.round(avg / 60)} min, worst {Math.round(worst / 60)} min, target 8 min (white mark).</p>
    </div>
  );
}

/** Citywide picture. How many incidents have help assigned and how many response times meet the target. */
export function CoverageChart() {
  const incidents = useOpsStore((s) => s.incidents);
  const assignments = useOpsStore((s) => s.assignments);
  const s = useMemo(() => {
    const inc = Object.values(incidents);
    const withUnits = new Set(Object.values(assignments).map((a) => a.incident_id));
    const covered = inc.filter((i) => withUnits.has(i.id)).length;
    const a = Object.values(assignments);
    const onTarget = a.filter((x) => x.eta_s <= ETA_TARGET_S).length;
    return { total: inc.length, covered, a: a.length, onTarget };
  }, [incidents, assignments]);
  if (!s.total) return <p className="text-xs text-neutral-500">No incidents yet.</p>;
  return (
    <div>
      <Bar label="Incidents with units assigned" value={s.covered / s.total} color="#34d399" text={`${s.covered} of ${s.total}`} />
      <Bar label="Dispatches within 8 min" value={s.a ? s.onTarget / s.a : 0} color="#60a5fa" text={s.a ? `${s.onTarget} of ${s.a}` : 'none yet'} />
    </div>
  );
}
