import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { buildRows, coachingLines, totalScore } from '../console/score';
import { formatClock } from '../console/format';

/** After-action report (spec 11.9, AT-14). Replaces the old Compare page. PDF export uses the browser print dialog. */
export function ReportPage() {
  const incidents = useOpsStore((s) => s.incidents);
  const assignments = useOpsStore((s) => s.assignments);
  const suggestions = useOpsStore((s) => s.suggestions);
  const units = useOpsStore((s) => s.units);
  const shift = useOpsStore((s) => s.shift);
  const report = useOpsStore((s) => s.report);

  const rows = useMemo(
    () => buildRows({
      incidents: Object.values(incidents), assignments: Object.values(assignments), suggestions: Object.values(suggestions),
      unitTypeOf: (id) => units[id]?.type, callsignOf: (id) => units[id]?.callsign ?? id,
    }),
    [incidents, assignments, suggestions, units],
  );
  const total = rows.length ? totalScore(rows) : report?.score ?? shift?.score ?? 0;
  const coach = useMemo(() => coachingLines(rows), [rows]);
  const aiHeld = rows.reduce((s, r) => s + r.aiAccepted, 0);
  const aiSug = rows.reduce((s, r) => s + r.aiSuggested, 0);

  return (
    <main className="report h-[100dvh] overflow-y-auto bg-[#080808] px-4 py-4 text-neutral-100 md:px-10">
      <style>{`@media print { .no-print { display: none !important; } .report { background: #fff !important; color: #111 !important; height: auto !important; overflow: visible !important; font-family: C059, 'URW Bookman', serif; } .report * { color: #111 !important; border-color: #bbb !important; background: transparent !important; } }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link to="/console" className="text-xs text-amber-400 hover:underline">Back to the console</Link>
        <button type="button" onClick={() => window.print()} className="flex min-h-[44px] items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-300">
          <Printer size={14} />Export PDF
        </button>
      </div>
      <h1 className="text-xl font-bold tracking-wide text-amber-400">After-action report</h1>
      <p className="mt-1 text-xs text-neutral-500">{shift ? `${shift.mode} shift, ${shift.city}` : 'No shift loaded'}</p>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Summary">
        {[['Score', String(Math.round(total))], ['Incidents', String(rows.length)], ['AI suggestions taken', aiSug ? `${aiHeld} of ${aiSug}` : 'none'], ['Median to first dispatch', report?.median_pickup_to_dispatch_s !== undefined ? formatClock(report.median_pickup_to_dispatch_s) : medianOf(rows)]].map(([k, v]) => (
          <div key={k} className="rounded-md border border-white/10 bg-[#111] p-3"><p className="text-[10px] uppercase tracking-wider text-neutral-500">{k}</p><p className="mt-1 font-mono text-lg tabular-nums text-neutral-100">{v}</p></div>
        ))}
      </section>

      <section className="mt-6" aria-label="Coaching">
        <h2 className="text-sm font-semibold text-neutral-100">Coaching</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-neutral-300">{coach.map((c) => <li key={c}>{c}</li>)}</ol>
      </section>

      <section className="mt-6" aria-label="Timeline">
        <h2 className="text-sm font-semibold text-neutral-100">Timeline, you versus the AI</h2>
        {rows.length === 0 && <p className="mt-2 text-xs text-neutral-500">No incidents yet. Run a shift, then come back.</p>}
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead><tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-neutral-500">
              <th className="py-1.5 pr-3">Incident</th><th className="pr-3">Priority</th><th className="pr-3">First unit</th><th className="pr-3">Units</th><th className="pr-3">You chose</th><th className="pr-3">AI suggested</th><th className="pr-3">Score</th><th>Note</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.incidentId} className="border-b border-white/5 align-top">
                <td className="py-1.5 pr-3 font-semibold">{r.title}</td><td className="pr-3 font-mono">{r.priority}</td>
                <td className="pr-3 font-mono">{r.dispatchSeconds === undefined ? 'none' : formatClock(r.dispatchSeconds)}</td>
                <td className="pr-3">{r.units.join(', ') || 'none'}</td><td className="pr-3">{r.operatorChoices}</td>
                <td className="pr-3">{r.aiSuggested ? `${r.aiSuggested} (took ${r.aiAccepted}, rejected ${r.aiRejected})` : 'none'}</td>
                <td className="pr-3 font-mono">{Math.round(r.score)}</td><td className="text-neutral-400">{r.note}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-neutral-500">Where the AI would have been faster is not measured yet. It needs the suggestion time for each incident, which the stream does not carry.</p>
      </section>
    </main>
  );
}

function medianOf(rows: { dispatchSeconds?: number }[]): string {
  const v = rows.map((r) => r.dispatchSeconds).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  return v.length ? formatClock(v[Math.floor(v.length / 2)]) : 'none';
}
