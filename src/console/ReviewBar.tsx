import { ShieldAlert, Check, Hand } from 'lucide-react';
import { useConsoleStore } from './consoleStore';
import { useSimStore } from './simStore';
import { needsReview, useReviewStore } from './reviewStore';

/** Shown when the commander agent asked for a human. The operator approves the plan or takes over. */
export function ReviewBar({ incidentId }: { incidentId: string }) {
  const flags = useSimStore((s) => s.plans[incidentId]?.flags);
  const decision = useReviewStore((s) => s.decided[incidentId]);
  if (!flags?.length) return null;
  const pending = needsReview(flags, !!decision);
  return (
    <div className={`mb-3 rounded-md border p-2 text-xs ${pending ? 'border-amber-500/60 bg-amber-500/10' : 'border-white/10 bg-[#111]'}`} role="status">
      <p className="flex items-center gap-1.5 font-semibold text-amber-300"><ShieldAlert size={14} aria-hidden /> Agents asked for operator review</p>
      <ul className="mt-1 list-disc pl-4 text-neutral-200">{flags.map((f, i) => <li key={i}>{f}</li>)}</ul>
      {pending ? (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => { useReviewStore.getState().decide(incidentId, 'approved'); useConsoleStore.getState().setNotice('Plan approved by the operator'); }}
            className="flex min-h-9 flex-1 items-center justify-center gap-1 rounded-md bg-emerald-500 px-2 font-semibold text-black hover:bg-emerald-400"><Check size={14} aria-hidden /> Approve plan</button>
          <button type="button" onClick={() => { useReviewStore.getState().decide(incidentId, 'overridden'); useConsoleStore.getState().setPanelTab('units'); useConsoleStore.getState().setNotice('Operator took over, assign units by hand'); }}
            className="flex min-h-9 flex-1 items-center justify-center gap-1 rounded-md border border-white/20 px-2 font-semibold text-neutral-100 hover:bg-white/10"><Hand size={14} aria-hidden /> Override</button>
        </div>
      ) : (
        <p className="mt-1 text-neutral-400">{decision?.decision === 'approved' ? 'Approved by the operator.' : 'Overridden, the operator is assigning units.'}</p>
      )}
    </div>
  );
}
