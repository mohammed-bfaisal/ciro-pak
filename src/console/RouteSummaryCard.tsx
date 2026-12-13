import { Route as RouteIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useClosureStore } from '../realism/closures';
import { useBedStore } from '../realism/hospitalBeds';
import { HOSPITALS } from './hospitals';
import { formatEta } from './routes';
import { summariseRoutes } from './routeSummary';
import { useSimStore } from './simStore';

/** Road distance, travel time, hospital and detours for the units sent to the selected incident. */
export function RouteSummaryCard({ incidentId }: { incidentId: string }) {
  const plan = useSimStore((s) => s.plans[incidentId]);
  const closures = useClosureStore((s) => s.closures);
  const transports = useBedStore((s) => s.transports);
  const sum = useMemo(() => (plan?.picks.length ? summariseRoutes(plan.picks as never, closures) : null), [plan, closures]);
  if (!sum || !plan) return null;
  const unitIds = new Set((plan.picks as unknown as { unitId: string }[]).map((p) => p.unitId));
  const trip = transports.filter((t) => unitIds.has(t.unitId)).slice(-1)[0];
  const hospital = trip ? HOSPITALS.find((h) => h.id === trip.to)?.name : undefined;
  const from = trip?.divertedFrom ? HOSPITALS.find((h) => h.id === trip.divertedFrom)?.name : undefined;
  return (
    <div className="mb-3 rounded-md border border-white/10 bg-[#111] p-2 text-xs">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-400"><RouteIcon size={13} aria-hidden /> Response routes</p>
      <table className="mt-1 w-full">
        <tbody>
          {sum.rows.map((r) => (
            <tr key={r.callsign} className="border-b border-white/5 last:border-0">
              <td className="py-1 font-semibold text-neutral-100">{r.callsign}</td>
              <td className="py-1 text-neutral-400">{r.km != null ? `${r.km.toFixed(1)} km ${r.road ? 'road' : 'straight line'}` : '-'}</td>
              <td className="py-1 text-right font-mono text-neutral-200">{r.etaS != null ? `${r.road ? '' : '~'}${formatEta(r.etaS)}` : '-'}</td>
              <td className="py-1 text-right">{r.detour && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-red-300">Detour</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sum.fastestS != null && <p className="mt-1 text-neutral-300">First unit arrives in <span className="font-semibold">{formatEta(sum.fastestS)}</span>{sum.detours ? `, ${sum.detours} on a flood detour` : ''}.</p>}
      {hospital && <p className="mt-0.5 text-neutral-300">Patient goes to <span className="font-semibold">{hospital}</span>{from ? `, diverted from ${from} (ER full)` : ''}.</p>}
    </div>
  );
}
