import { ChevronDown, ChevronUp } from 'lucide-react';
import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from './consoleStore';
import { ruleBrief, snapshot } from './brief';

/** AG-8 brief. Three sentences, collapsible. Uses the server brief when present, otherwise a local rule brief. */
export function BriefCard({ className = '' }: { className?: string }) {
  const brief = useOpsStore((s) => s.brief);
  const incidents = useOpsStore((s) => s.incidents);
  const assignments = useOpsStore((s) => s.assignments);
  const units = useOpsStore((s) => s.units);
  const open = useConsoleStore((s) => s.briefOpen);
  const toggle = useConsoleStore((s) => s.toggleBrief);

  const local = useMemo(
    () => ruleBrief(snapshot(Object.values(incidents), Object.values(assignments), Object.values(units))),
    [incidents, assignments, units],
  );
  const sentences = brief?.sentences?.length ? brief.sentences : local;
  const by = brief?.sentences?.length ? brief.generated_by : 'rules';

  return (
    <aside aria-label="Situation brief" className={`rounded-lg border border-white/10 bg-[#111]/90 text-xs backdrop-blur ${className}`}>
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 text-left">
        <span className="font-semibold uppercase tracking-wider text-amber-400">Brief</span>
        {!open && <span className="truncate text-neutral-300">{sentences[0]}</span>}
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="space-y-1 px-3 pb-3 text-neutral-200">
          {sentences.map((s) => <p key={s}>{s}</p>)}
          <p className="pt-1 text-[11px] text-neutral-500">Written by {by}</p>
        </div>
      )}
    </aside>
  );
}
