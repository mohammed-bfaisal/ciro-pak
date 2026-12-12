import { useEffect, useRef, useState } from 'react';
import { Camera as CameraIcon, Check, X } from 'lucide-react';
import type { Incident } from '../ops/types';
import { footageFor } from './incidentFootage';
import { checkCameras, imageSrc, sendFeedback, verdictChip, type CameraResult, type ChipTone } from './cameraCheck';

const TONE: Record<ChipTone, string> = {
  hazard: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  clear: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  error: 'bg-red-500/15 text-red-300 border-red-500/30',
  off: 'bg-white/5 text-neutral-400 border-white/10',
};

const HINT: Record<string, string> = { fire: 'fire', flood: 'flood', crowd: 'crowd_disturbance', violence: 'violent_incident' };

export function CameraTab({ incident, city }: { incident: Incident; city?: string }) {
  const [results, setResults] = useState<CameraResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { setResults(null); setErr(null); setSent({}); }, [incident.id]);

  const footage = footageFor(incident);
  const [hasFile, setHasFile] = useState(false);
  useEffect(() => {
    setHasFile(false);
    if (!footage) return;
    void fetch(footage.file, { method: 'HEAD' }).then((r) => setHasFile(r.ok && (r.headers.get('content-type') ?? '').startsWith('video'))).catch(() => setHasFile(false));
  }, [footage?.file]);
  const loc = incident.location;
  const run = async () => {
    if (!loc) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true); setErr(null);
    try {
      const res = await checkCameras({ incident_id: incident.id, lat: loc.lat, lon: loc.lon, city, scenario_hint: HINT[incident.type] }, ac.signal);
      setResults(res.cameras);
      if (!res.enabled) setErr('The camera service is not configured, so nothing was analysed.');
    } catch (e) {
      if (!ac.signal.aborted) setErr(e instanceof Error ? e.message : 'Camera check failed');
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  };

  const answer = async (cameraId: string, matches: boolean) => {
    setSent((s) => ({ ...s, [cameraId]: matches }));
    try { await sendFeedback(incident.id, cameraId, matches); } catch { setSent((s) => { const n = { ...s }; delete n[cameraId]; return n; }); }
  };

  return (
    <div className="space-y-2">
      {footage && hasFile && (
        <div>
          <video src={footage.file} controls muted loop playsInline className="w-full rounded-md border border-white/10 bg-black" aria-label={footage.label} />
          <p className="mt-1 text-[11px] text-neutral-500">Recorded footage, {footage.label}. Local demo use only.</p>
        </div>
      )}
      <button type="button" onClick={run} disabled={busy || !loc} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-300 disabled:opacity-50">
        <CameraIcon size={14} />
        {busy ? 'Analysing' : results ? 'Check again' : 'Check cameras'}
        {busy && <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />}
      </button>
      {!loc && <p className="text-xs text-neutral-500">This incident has no location yet.</p>}
      {err && <p role="alert" className="text-xs text-red-300">{err}</p>}
      {results && results.length === 0 && <p className="text-xs text-neutral-500">No licensed camera can see this spot.</p>}
      {results?.map((r) => {
        const chip = verdictChip(r);
        const src = imageSrc(r.analysis);
        const answered = sent[r.camera_id];
        return (
          <div key={r.camera_id} className="rounded-md border border-white/10 bg-[#111] p-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-neutral-100">{r.label}</span>
              {r.demo && <span className="rounded bg-white/10 px-1.5 text-[11px] font-semibold tracking-wider text-neutral-300">DEMO FRAME</span>}
            </div>
            {src && <img src={src} alt={`Annotated frame from ${r.label}`} className="mt-2 w-full rounded border border-white/10" />}
            <span className={`mt-2 inline-block rounded border px-2 py-0.5 font-mono text-[11px] ${TONE[chip.tone]}`}>{chip.text}</span>
            {r.analysis?.people_count !== undefined && r.analysis.people_count > 0 && <p className="mt-1 text-neutral-400">People detected {r.analysis.people_count}</p>}
            {r.error && <p className="mt-1 text-neutral-500">{r.error}</p>}
            {r.analysis?.notes && <p className="mt-1 text-neutral-300">{r.analysis.notes}</p>}
            {r.analysis?.matches_report && <p className="mt-1 text-neutral-400">Matches the report, {r.analysis.matches_report}{r.analysis.traffic ? `. Traffic ${r.analysis.traffic}` : ''}</p>}
            {r.analysis?.method_summary && <p className="mt-1 text-[11px] text-neutral-500">{r.analysis.method_summary}</p>}
            {r.analysis && (
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => answer(r.camera_id, true)} aria-pressed={answered === true} className={`flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-md border text-[11px] ${answered === true ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' : 'border-white/10 text-neutral-300'}`}><Check size={12} />Matches the call</button>
                <button type="button" onClick={() => answer(r.camera_id, false)} aria-pressed={answered === false} className={`flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-md border text-[11px] ${answered === false ? 'border-red-500/50 bg-red-500/15 text-red-300' : 'border-white/10 text-neutral-300'}`}><X size={12} />Does not match</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
