import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from './consoleStore';
import { CoverageChart, PriorityChart, TypeMixChart, UnitStatusChart } from './Charts';
import { INCIDENT_COLORS, UNIT_COLORS } from './theme';
import { TracePage } from '../pages/TracePage';
import { SettingsPage } from '../pages/SettingsPage';

type Tab = 'analytics' | 'signals' | 'crises' | 'resources' | 'trace' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'analytics', label: 'Analytics' },
  { id: 'signals', label: 'Signals' },
  { id: 'crises', label: 'Crises' },
  { id: 'resources', label: 'Resources' },
  { id: 'trace', label: 'Trace' },
  { id: 'settings', label: 'Settings' },
];

const STATUS_COLOR: Record<string, string> = { available: 'text-emerald-300', en_route: 'text-amber-300', on_scene: 'text-blue-300', returning: 'text-neutral-300', out_of_service: 'text-red-300' };

function Signals() {
  const calls = useOpsStore((s) => s.calls);
  const verdicts = useOpsStore((s) => s.verdicts);
  const suggestions = useOpsStore((s) => s.suggestions);
  const rows = useMemo(() => Object.values(calls).sort((a, b) => b.stub.started_at.localeCompare(a.stub.started_at)), [calls]);
  const vs = Object.values(verdicts);
  const ss = Object.values(suggestions).filter((s) => s.status === 'open');
  return (
    <div className="space-y-4 p-3">
      <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Calls ({rows.length})</h3>
        {rows.length === 0 && <p className="text-xs text-neutral-500">No calls yet.</p>}
        {rows.map((c) => (
          <div key={c.stub.id} className="mb-1.5 rounded-lg bg-[#1a1a1a] p-2.5">
            <p className="text-[11px] text-neutral-400">{c.stub.from_masked ?? 'Unknown caller'} · {c.stub.language_hint ?? 'en'}</p>
            <p className="text-xs text-neutral-100">{c.final?.text ?? (c.partial || '...')}</p>
          </div>
        ))}
      </section>
      <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Camera verdicts ({vs.length})</h3>
        {vs.length === 0 && <p className="text-xs text-neutral-500">No camera verdicts yet.</p>}
        {vs.map((v) => (
          <div key={v.id} className="mb-1.5 rounded-lg bg-[#1a1a1a] p-2.5 text-xs text-neutral-100">{v.camera_id}: {v.labels.join(', ') || 'nothing detected'} {v.confidence !== undefined && <span className="text-neutral-400">({Math.round(v.confidence * 100)}%)</span>}</div>
        ))}
      </section>
      <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Open suggestions ({ss.length})</h3>
        {ss.map((s) => <div key={s.id} className="mb-1.5 rounded-lg bg-[#1a1a1a] p-2.5 text-xs text-neutral-100">{s.kind}: {s.reason}</div>)}
      </section>
    </div>
  );
}

function Crises() {
  const incidents = useOpsStore((s) => s.incidents);
  const select = useConsoleStore((s) => s.selectIncident);
  const close = useConsoleStore((s) => s.openDrawer);
  const rows = useMemo(() => Object.values(incidents).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)), [incidents]);
  return (
    <div className="space-y-1.5 p-3">
      <p className="text-xs text-neutral-500">{rows.length} incidents, highest priority first.</p>
      {rows.map((i) => (
        <button key={i.id} type="button" onClick={() => { select(i.id); close(null); }} className="flex w-full items-center gap-2 rounded-lg bg-[#1a1a1a] p-2.5 text-left hover:bg-[#222]">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: INCIDENT_COLORS[i.type] ?? INCIDENT_COLORS.unknown }} />
          <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-neutral-100">{i.extracted?.type?.value ?? i.type.replace('_', ' ')}</span><span className="block truncate text-[11px] text-neutral-400">{i.address_text ?? 'Location unknown'}</span></span>
          <span className="text-[11px] uppercase text-neutral-400">{i.status.replace('_', ' ')}</span>
          <span className="font-mono text-xs text-amber-300">{Math.round(i.priority ?? 0)}</span>
        </button>
      ))}
    </div>
  );
}

function Resources() {
  const units = useOpsStore((s) => s.units);
  const list = useMemo(() => Object.values(units), [units]);
  const count = (st: string) => list.filter((u) => (u.status ?? 'available') === st).length;
  return (
    <div className="space-y-3 p-3">
      <div className="grid grid-cols-4 gap-2 text-center">
        {[['Total', list.length, 'text-neutral-100'], ['Available', count('available'), 'text-emerald-300'], ['En route', count('en_route'), 'text-amber-300'], ['On scene', count('on_scene'), 'text-blue-300']].map(([l, n, c]) => (
          <div key={String(l)} className="rounded-lg bg-[#1a1a1a] p-2"><div className={`text-lg font-bold ${c}`}>{n}</div><div className="text-[11px] text-neutral-500">{l}</div></div>
        ))}
      </div>
      {list.map((u) => (
        <div key={u.id} className="flex items-center gap-2 rounded-lg bg-[#1a1a1a] p-2.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: UNIT_COLORS[u.type ?? ''] ?? '#f5f5f5' }} />
          <span className="flex-1 text-xs font-semibold text-neutral-100">{u.callsign ?? u.id}<span className="ml-2 font-normal text-neutral-500">{u.type?.replace('_', ' ')}</span></span>
          <span className={`text-[11px] uppercase ${STATUS_COLOR[u.status ?? 'available']}`}>{(u.status ?? 'available').replace('_', ' ')}</span>
        </div>
      ))}
    </div>
  );
}

/** Everything that used to have its own page, in one drawer. The console stays as it is. */
export function OptionsDrawer() {
  const [tab, setTab] = useState<Tab>('analytics');
  return (
    <div>
      <div role="tablist" className="sticky top-0 z-10 flex gap-1 border-b border-white/10 bg-[#080808] p-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`min-h-11 rounded-md px-3 text-xs font-semibold ${tab === t.id ? 'bg-amber-500 text-black' : 'text-neutral-300 hover:bg-white/10'}`}>{t.label}</button>
        ))}
        <Link to="/report" className="ml-auto flex min-h-11 items-center rounded-md px-3 text-xs font-semibold text-neutral-300 hover:bg-white/10">Report</Link>
      </div>
      {tab === 'analytics' && (
        <div className="space-y-5 p-3">
          <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Incident priority</h3><PriorityChart /></section>
          <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Incident types</h3><TypeMixChart /></section>
          <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Coverage and response</h3><CoverageChart /></section>
          <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">Fleet status</h3><UnitStatusChart /></section>
        </div>
      )}
      {tab === 'signals' && <Signals />}
      {tab === 'crises' && <Crises />}
      {tab === 'resources' && <Resources />}
      {tab === 'trace' && <TracePage />}
      {tab === 'settings' && <SettingsPage />}
    </div>
  );
}
