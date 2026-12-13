import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { CITY_COORDS } from '../constants/mapStyles';
import { useCityStore } from '../store/cityStore';
import { useConsoleStore } from '../console/consoleStore';
import { effectiveHazards, useHazardStore } from './hazardStore';
import { useWorldStore } from './worldStore';

const POLL_MS = 10 * 60 * 1000;

/** Loads the hazard feed for the city and keeps it fresh. Renders the strongest alert as a dismissible banner. */
export function HazardBanner() {
  const city = useCityStore((s) => s.city);
  const [lon, lat] = CITY_COORDS[city].center;
  const { data, demoStorm, load } = useHazardStore();
  const { alertDismissed, dismissAlert } = useWorldStore();
  const openDrawer = useConsoleStore((s) => s.openDrawer);

  useEffect(() => {
    void load(lat, lon);
    const t = setInterval(() => void load(lat, lon), POLL_MS);
    return () => clearInterval(t);
  }, [load, lat, lon]);

  const { alerts } = effectiveHazards(data, demoStorm);
  const top = alerts.find((a) => a.level === 'warning' || a.level === 'alert') ?? alerts[0];
  if (!top) return null;
  const key = `${top.kind}:${top.level}:${top.simulated ? 's' : 'r'}`;
  if (alertDismissed === key) return null;
  const hot = top.level === 'warning' || top.level === 'alert';
  return (
    <div role="status" className={`absolute right-3 top-14 z-[34] flex max-w-[min(420px,calc(100%-1.5rem))] items-start gap-2 rounded-lg border p-2.5 text-xs shadow-xl backdrop-blur md:right-[396px] ${hot ? 'border-red-400/60 bg-red-950/80 text-red-100' : 'border-amber-400/50 bg-amber-950/80 text-amber-100'}`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <button type="button" onClick={() => openDrawer('world')} className="text-left">{top.text}{top.simulated ? ' Demo storm.' : ''}<span className="ml-1 underline">Open</span></button>
      <button type="button" onClick={() => dismissAlert(key)} aria-label="Dismiss alert" className="ml-1 rounded p-1 hover:bg-white/10"><X size={12} /></button>
    </div>
  );
}
