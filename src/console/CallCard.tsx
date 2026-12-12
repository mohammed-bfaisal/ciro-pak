import { Phone } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { confidenceTone, fieldRows, liveCall, maskNumber, visibleText } from './callRules';

const LABEL: Record<string, string> = { type: 'Type', location: 'Location', injured: 'Injured', hazards: 'Hazards' };
const DOT = { unknown: 'bg-amber-400', low: 'bg-amber-400', ok: 'bg-emerald-400' } as const;

/** Slides in over the left of the map while a call is live (spec 11.4). Collapses into the queue card after the window. */
export function CallCard() {
  const calls = useOpsStore((s) => s.calls);
  const lastAt = useOpsStore((s) => s.lastAt);
  const incidents = useOpsStore((s) => s.incidents);
  const call = useMemo(() => liveCall(calls, lastAt), [calls, lastAt]);

  const finalSeenAt = useRef<{ id: string; at: number } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 150);
    return () => clearInterval(t);
  }, []);

  if (!call) return null;
  if (call.final && finalSeenAt.current?.id !== call.id) finalSeenAt.current = { id: call.id, at: Date.now() };
  const sinceFinal = call.final && finalSeenAt.current ? Date.now() - finalSeenAt.current.at : 0;
  const text = visibleText(call, sinceFinal);
  const incident = Object.values(incidents).find((i) => i.signal_ids.includes(call.id));
  const rows = fieldRows(incident);
  const ringing = !call.partial && !call.final;

  return (
    <section
      className="absolute left-2 top-16 z-30 w-[min(340px,calc(100%-1rem))] animate-[slidein_250ms_ease-out] rounded-xl border border-amber-500/50 bg-[#111]/95 p-3 shadow-xl backdrop-blur md:left-[336px]"
      aria-live="polite"
      aria-label="Live call"
    >
      <style>{'@keyframes slidein{from{transform:translateX(-16px);opacity:0}to{transform:none;opacity:1}}'}</style>
      <div className="flex items-center gap-2">
        <Phone size={16} className={`text-amber-400 ${ringing ? 'animate-pulse' : ''}`} />
        <span className="text-sm font-semibold text-neutral-100">{ringing ? 'Incoming call' : 'On the line'}</span>
        <span className="ml-auto font-mono text-xs text-neutral-400">{maskNumber(call.from_masked)}</span>
      </div>
      <div className="mt-2 flex h-5 items-end gap-0.5" aria-hidden>
        {Array.from({ length: 24 }, (_, i) => (
          <span key={i} className="w-1 rounded-sm bg-amber-500/70" style={{ height: `${ringing || call.final ? 15 : 25 + ((i * 37 + Math.floor(Date.now() / 150)) % 70)}%` }} />
        ))}
      </div>
      <p className="mt-2 min-h-[3.2rem] text-sm leading-snug text-neutral-100">
        {text || <span className="text-neutral-500">Waiting for the caller</span>}
        {!call.final && text && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-amber-400 align-middle" />}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-white/10 pt-2">
        {rows.map((r) => (
          <div key={r.key} className="min-w-0">
            <dt className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-neutral-500">
              <span className={`h-1.5 w-1.5 rounded-full ${DOT[confidenceTone(r.confidence)]}`} />
              {LABEL[r.key]}
            </dt>
            <dd className={`truncate text-xs ${r.value ? 'text-neutral-100' : 'text-amber-400/80'}`}>{r.value ?? 'Unknown'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
