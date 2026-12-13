import { useEffect, useMemo, useState } from 'react';
import { History, ListOrdered, Radio } from 'lucide-react';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from '../console/consoleStore';
import { effectiveHazards, useHazardStore } from '../world/hazardStore';
import { getEntries, useJournalStore } from './journal';
import { goLive, goPast, useTimeStore } from './timeTravel';

const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour12: false });

interface Future { at: number; label: string }

/** What is expected next, worked out from the live data. These are projections, not recorded events. */
export function projectFuture(now: number, assignments: { unit_id: string; confirmed_at: string; eta_s: number }[], deadlines: { id: string; at: string }[], rainPeak: { at: number; mm: number } | null): Future[] {
  const out: Future[] = [];
  for (const a of assignments) {
    const at = Date.parse(a.confirmed_at) + a.eta_s * 1000;
    if (Number.isFinite(at) && at > now) out.push({ at, label: `${a.unit_id} arrives` });
  }
  for (const d of deadlines) {
    const at = Date.parse(d.at);
    if (Number.isFinite(at) && at > now) out.push({ at, label: `Response deadline ${d.id}` });
  }
  if (rainPeak && rainPeak.at > now && rainPeak.mm >= 4) out.push({ at: rainPeak.at, label: `Rain peak ${rainPeak.mm.toFixed(0)} mm an hour` });
  return out.sort((a, b) => a.at - b.at).slice(0, 6);
}

/** Past, present and future for the console. Drag back to see the shift as it was, press Live to return. */
export function TimeBar() {
  const count = useJournalStore((s) => s.count);
  const startedAt = useJournalStore((s) => s.startedAt);
  const viewT = useTimeStore((s) => s.viewT);
  const openDrawer = useConsoleStore((s) => s.openDrawer);
  const assignments = useOpsStore((s) => s.assignments);
  const incidents = useOpsStore((s) => s.incidents);
  const units = useOpsStore((s) => s.units);
  const hazards = useHazardStore((s) => s.data);
  const demo = useHazardStore((s) => s.demoStorm);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const first = getEntries()[0]?.wall ?? startedAt;
  const span = Math.max(1000, now - first);
  const past = viewT != null;
  const shown = viewT ?? now;

  const future = useMemo(() => {
    const hz = effectiveHazards(hazards, demo).hours;
    const peak = hz.reduce<{ at: number; mm: number } | null>((a, h) => (!a || h.mm > a.mm ? { at: Date.parse(h.t), mm: h.mm } : a), null);
    const deadlines = Object.values(incidents).filter((i) => i.deadline_at && i.status !== 'resolved' && i.status !== 'dismissed').map((i) => ({ id: i.id, at: i.deadline_at as string }));
    return projectFuture(shown, Object.values(assignments).map((a) => ({ ...a, unit_id: units[a.unit_id]?.callsign ?? a.unit_id })), deadlines, peak);
  }, [assignments, incidents, units, hazards, demo, shown]);

  return (
    <div className="absolute bottom-[132px] left-[336px] right-[396px] z-[25] hidden rounded-lg border border-white/10 bg-[#0c0c0c]/90 px-3 py-2 text-xs text-neutral-200 shadow-xl backdrop-blur lg:block" role="group" aria-label="Time">
      <div className="flex items-center gap-3">
        <span className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${past ? 'bg-amber-500/20 text-amber-200' : 'bg-emerald-500/15 text-emerald-300'}`}>
          {past ? <History size={12} /> : <Radio size={12} />}{past ? 'PAST' : 'LIVE'}
        </span>
        <span className="font-mono text-sm">{clock(shown)}</span>
        <input
          type="range" aria-label="Move back in time" min={0} max={span} step={1000}
          value={past ? (viewT as number) - first : span}
          onChange={(e) => { const v = Number(e.target.value); if (v >= span - 1500) goLive(); else goPast(first + v); }}
          className="h-2 min-w-0 flex-1 accent-amber-500" disabled={count === 0}
        />
        <button type="button" onClick={goLive} disabled={!past} className="min-h-[32px] rounded-md border border-white/10 px-2.5 font-semibold hover:bg-white/10 disabled:opacity-40">Live</button>
        <button type="button" onClick={() => openDrawer('log')} className="flex min-h-[32px] items-center gap-1 rounded-md border border-white/10 px-2.5 hover:bg-white/10"><ListOrdered size={12} />Log {count}</button>
      </div>
      <div className="mt-1.5 flex items-center gap-2 overflow-x-auto whitespace-nowrap text-[11px] text-neutral-400">
        <span className="font-semibold text-sky-300">Next</span>
        {future.length === 0 && <span>Nothing scheduled. Arrivals, deadlines and rain peaks show here.</span>}
        {future.map((f, i) => <span key={i} className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-sky-200">{clock(f.at)} {f.label}</span>)}
        <span className="ml-auto text-neutral-600">projected</span>
      </div>
      {past && <p className="mt-1 text-[11px] text-amber-300">Viewing the shift as it was. New events are still recorded and will be there when you return to Live.</p>}
    </div>
  );
}
