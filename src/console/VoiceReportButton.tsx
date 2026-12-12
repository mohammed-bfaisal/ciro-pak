import { Mic, Square, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { sendVoiceReport, type VoiceReport } from '../api/voiceReport';
import { CITY_COORDS } from '../constants/mapStyles';
import { useOpsStore } from '../ops/opsStore';
import { useCityStore } from '../store/cityStore';
import { useConsoleStore } from './consoleStore';
import { useSimStore } from './simStore';

const PRIORITY: Record<string, number> = { low: 25, medium: 50, high: 75, critical: 90 };
const MAX_MS = 30000;
let serial = 0;

/** Turns a Gemini voice report into a call and an incident on the map. Exported for tests. */
export function incidentFromReport(r: VoiceReport, city: string, now = new Date()): { callId: string; incidentId: string; events: (Record<string, unknown> & { type: string })[] } | null {
  if (!r.ok) return null;
  serial += 1;
  const callId = `voice-call-${now.getTime()}-${serial}`;
  const incidentId = `voice-inc-${now.getTime()}-${serial}`;
  const c = (CITY_COORDS as Record<string, { center: [number, number] }>)[city];
  const loc = r.location ?? (c ? { lat: c.center[1], lon: c.center[0], name: `${city} (place not found)`, source: 'city centre', confidence: 0.2 } : null);
  if (!loc) return null;
  const at = now.toISOString();
  const text = r.english && r.english !== r.transcript ? `${r.transcript}\n(${r.english})` : (r.transcript ?? '');
  return {
    callId, incidentId, events: [
      { type: 'call.received', call: { id: callId, from_masked: 'Voice report', started_at: at, language_hint: r.language ?? 'ur' } },
      { type: 'call.transcript.final', callId, text, lang: r.language ?? 'ur' },
      { type: 'incident.created', incident: {
        id: incidentId, type: r.type ?? 'unknown', status: 'new', location: { lat: loc.lat, lon: loc.lon }, location_confidence: loc.confidence,
        address_text: loc.name, severity: r.severity ?? 'medium', credibility: 0.7, priority: PRIORITY[r.severity ?? 'medium'] ?? 50,
        signal_ids: [callId], assignment_ids: [], verdict_ids: [], created_at: at,
        extracted: {
          type: { value: r.type ?? 'unknown', confidence: 0.85 },
          location: { value: r.place || loc.name, confidence: loc.confidence },
          ...(r.injured ? { injured: { value: r.injured, confidence: 0.8 } } : {}),
          ...(r.hazards ? { hazards: { value: r.hazards, confidence: 0.8 } } : {}),
          ...(r.summary ? { summary: { value: r.summary, confidence: 0.8 } } : {}),
        },
      } },
    ],
  };
}

/** Records up to 30 seconds from the microphone and sends it to Gemini as an emergency report. */
export function VoiceReportButton() {
  const [state, setState] = useState<'idle' | 'recording' | 'sending'>('idle');
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notice = useConsoleStore((s) => s.setNotice);

  const finish = async (chunks: Blob[], mime: string) => {
    setState('sending');
    notice('Gemini is listening to the report');
    const city = useCityStore.getState().city;
    const r = await sendVoiceReport(new Blob(chunks, { type: mime }), city);
    setState('idle');
    const made = incidentFromReport(r, city);
    if (!made) { notice(`Voice report failed. ${r.error ?? 'Try again and name a landmark.'}`); return; }
    made.events.forEach((e) => useOpsStore.getState().applyLocal(e));
    useConsoleStore.getState().selectIncident(made.incidentId);
    const inc = made.events[2].incident as { location: { lat: number; lon: number } };
    useSimStore.getState().set({ focus: { lat: inc.location.lat, lon: inc.location.lon, n: Date.now() } });
    notice(`Voice report, ${r.type?.replace('_', ' ')} at ${r.location?.name ?? 'the city centre'}${r.location ? '' : ', place not found'}`);
  };

  const start = async () => {
    if (state === 'recording') { rec.current?.stop(); return; }
    if (state === 'sending') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => { clearTimeout(timer.current); stream.getTracks().forEach((t) => t.stop()); void finish(chunks, r.mimeType || 'audio/webm'); };
      rec.current = r;
      r.start();
      setState('recording');
      notice('Recording. Say what happened and where, then press the button again');
      timer.current = setTimeout(() => r.state === 'recording' && r.stop(), MAX_MS);
    } catch {
      notice('Microphone not available. Allow microphone access to report by voice');
    }
  };

  const label = state === 'recording' ? 'Stop and send voice report' : state === 'sending' ? 'Sending voice report' : 'Report an emergency by voice';
  return (
    <button type="button" onClick={start} aria-label={label} title={label} aria-pressed={state === 'recording'}
      className={`flex h-11 w-11 items-center justify-center rounded-md hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ${state === 'recording' ? 'text-red-400' : 'text-sky-300'}`}>
      {state === 'recording' ? <Square className="h-5 w-5 animate-pulse" aria-hidden /> : state === 'sending' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
    </button>
  );
}
