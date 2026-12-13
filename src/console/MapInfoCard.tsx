import { useWorldStore } from '../world/worldStore';
import { useEffect, useState } from 'react';
import { Camera as CameraIcon, Hospital as HospitalIcon, X } from 'lucide-react';
import { askCameraVision, type CameraVision } from '../api/cameraVision';
import { useOpsStore } from '../ops/opsStore';
import { CAMERAS } from './cameras';
import { useConsoleStore } from './consoleStore';
import { HOSPITALS } from './hospitals';
import { liveEr, useBedStore } from '../realism/hospitalBeds';
import { useMapPickStore } from './mapPickStore';

const ER_TONE = { open: 'text-emerald-300', busy: 'text-amber-300', full: 'text-red-300' } as const;

function CameraCard({ id }: { id: string }) {
  const cam = CAMERAS.find((c) => c.id === id);
  const selected = useConsoleStore((s) => s.selectedIncidentId);
  const incident = useOpsStore((s) => (selected ? s.incidents[selected] : undefined));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<CameraVision | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setRes(null); setErr(null); setBusy(false); }, [id]);
  if (!cam) return null;
  const ask = async () => {
    setBusy(true); setErr(null);
    const r = await askCameraVision({ lat: cam.lat, lon: cam.lon, camera_id: cam.id, type: incident?.type, description: incident?.address_text });
    setBusy(false);
    if (r.ok) setRes(r.data); else setErr(r.error);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100"><CameraIcon size={14} className="text-sky-300" />{cam.label}</div>
      {cam.still && <img src={`/demo/karachi/${cam.still}`} alt={`Still from ${cam.label}`} className="w-full rounded border border-white/10" />}
      <p className="text-[11px] text-neutral-500">Demo placement. The still is a real Karachi traffic frame paired with this spot, not a live feed. SATCS Karachi Traffic, Roboflow, CC BY 4.0.</p>
      <button type="button" onClick={ask} disabled={busy} className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md border border-sky-400/40 bg-sky-500/10 text-xs font-semibold text-sky-200 disabled:opacity-50">
        {busy ? 'Gemini is looking' : res ? 'Ask Gemini again' : 'Ask Gemini what it sees'}
      </button>
      {incident && <p className="text-[11px] text-neutral-500">The selected incident, {incident.type.replace('_', ' ')}, is sent as the report to match.</p>}
      {err && <p role="alert" className="text-xs text-red-300">{err}</p>}
      {res && (
        <div className="space-y-1 rounded-md border border-white/10 bg-[#111] p-2 text-xs text-neutral-300" aria-live="polite">
          {res.sees?.length ? <p>Sees {res.sees.join(', ')}.</p> : null}
          {res.hazards?.length ? <p>Hazards {res.hazards.join(', ')}.</p> : null}
          {res.matches_report && <p>Matches the report, {res.matches_report}.{res.traffic ? ` Traffic ${res.traffic}.` : ''}</p>}
          {res.note && <p className="text-neutral-400">{res.note}</p>}
          {res.vision_model && <p className="text-[11px] text-neutral-500">Read by {res.vision_model}</p>}
        </div>
      )}
    </div>
  );
}

function HospitalCard({ id }: { id: string }) {
  const h = HOSPITALS.find((x) => x.id === id);
  if (!h) return null;
  const taken = useBedStore((s) => s.taken);
  const transports = useBedStore((s) => s.transports).filter((t) => t.to === h.name);
  const st = liveEr(h, taken);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100"><HospitalIcon size={14} className="text-emerald-300" />{h.name}</div>
      <p className={`font-mono text-lg font-bold ${ER_TONE[st.level]}`}>{st.open} of {st.total} ER beds open</p>
      {transports.length > 0 && <p className="text-xs text-sky-300">{transports.length} ambulance{transports.length > 1 ? 's' : ''} received{transports.some((t) => t.divertedFrom) ? `, ${transports.filter((t) => t.divertedFrom).length} diverted here from a full ER` : ''}.</p>}
      <p className="text-[11px] text-neutral-500">Bed counts are SIMULATED, there is no live hospital feed. The position is real, from OpenStreetMap ({h.source}).</p>
    </div>
  );
}

/** Card for the camera or hospital the operator clicked on the map. */
export function MapInfoCard({ className = '' }: { className?: string }) {
  const pick = useMapPickStore((s) => s.pick);
  const setPick = useMapPickStore((s) => s.setPick);
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPick(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pick, setPick]);
  if (!pick) return null;
  return (
    <aside className={`rounded-lg border border-white/10 bg-[#080808]/95 p-3 shadow-2xl backdrop-blur ${className}`} aria-label={pick.kind === 'camera' ? 'Camera details' : 'Hospital details'}>
      <button type="button" onClick={() => setPick(null)} aria-label="Close details" className="absolute right-1 top-1 rounded-md p-2 text-neutral-400 hover:bg-white/10"><X size={14} /></button>
      {pick.kind === 'camera' ? <CameraCard id={pick.id} /> : <HospitalCard id={pick.id} />}
    </aside>
  );
}

/** Two chips to show or hide the camera and hospital markers. */
export function MapLayerChips({ className = '' }: { className?: string }) {
  const { showCameras, showHospitals, showIncidents, showUnits, showRoutes, showClosures, toggleCameras, toggleHospitals, toggleLayer } = useMapPickStore();
  const satOn = useWorldStore((s) => s.satOn);
  const setSatOn = useWorldStore((s) => s.setSatOn);
  const chip = (on: boolean) => `flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold ${on ? 'border-sky-400/50 bg-sky-500/15 text-sky-200' : 'border-white/10 bg-[#111] text-neutral-400'}`;
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="group" aria-label="Map markers">
      <button type="button" onClick={toggleCameras} aria-pressed={showCameras} className={chip(showCameras)}><CameraIcon size={12} />Cameras</button>
      <button type="button" onClick={toggleHospitals} aria-pressed={showHospitals} className={chip(showHospitals)}><HospitalIcon size={12} />Hospitals</button>
      <button type="button" onClick={() => toggleLayer('showIncidents')} aria-pressed={showIncidents} className={chip(showIncidents)}>Incidents</button>
      <button type="button" onClick={() => toggleLayer('showUnits')} aria-pressed={showUnits} className={chip(showUnits)}>Units</button>
      <button type="button" onClick={() => toggleLayer('showRoutes')} aria-pressed={showRoutes} className={chip(showRoutes)}>Routes</button>
      <button type="button" onClick={() => toggleLayer('showClosures')} aria-pressed={showClosures} className={chip(showClosures)}>Closures</button>
      <button type="button" onClick={() => setSatOn(!satOn)} aria-pressed={satOn} className={chip(satOn)}>Satellite</button>
    </div>
  );
}
