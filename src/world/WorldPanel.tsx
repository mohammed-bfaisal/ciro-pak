import { useEffect } from 'react';
import { useCityStore } from '../store/cityStore';
import { CITY_COORDS } from '../constants/mapStyles';
import { effectiveHazards, useHazardStore } from './hazardStore';
import { SAT_LAYERS, STORM_DAY_HINT, clampDay, isoDay, latestDay, satLayer } from './satellite';
import { useWorldStore } from './worldStore';

const LEVEL_TONE: Record<string, string> = { warning: 'border-red-400/50 bg-red-500/10 text-red-200', alert: 'border-red-400/50 bg-red-500/10 text-red-200', watch: 'border-amber-400/50 bg-amber-500/10 text-amber-200', notice: 'border-sky-400/40 bg-sky-500/10 text-sky-200' };

function Bars({ values, max }: { values: number[]; max: number }) {
  return (
    <div className="flex h-16 items-end gap-0.5" role="img" aria-label="Rain per hour for the next 24 hours">
      {values.map((v, i) => (
        <div key={i} className="flex-1 rounded-t bg-sky-400/70" style={{ height: `${Math.max(2, (v / max) * 100)}%` }} title={`${v.toFixed(1)} mm`} />
      ))}
    </div>
  );
}

/** Real hazards and daily satellite imagery for the console city. Everything here is real data unless it says simulated. */
export function WorldPanel() {
  const city = useCityStore((s) => s.city);
  const [lon, lat] = CITY_COORDS[city].center;
  const { data, loading, error, demoStorm, setDemoStorm, load, rainDay, rainError, loadRainDay } = useHazardStore();
  const { satOn, setSatOn, layer, setLayer, day, setDay, latest, setLatest } = useWorldStore();
  const eff = effectiveHazards(data, demoStorm);
  const peak = Math.max(4, ...eff.hours.map((h) => h.mm));
  const sat = satLayer(layer);

  useEffect(() => { void load(lat, lon); }, [load, lat, lon]);
  useEffect(() => { void loadRainDay(day, lat, lon); }, [loadRainDay, day, lat, lon]);

  const pick = (offset: number) => setDay(isoDay(offset));
  const newest = latest[layer];
  useEffect(() => {
    if (latest[layer] !== undefined) return;
    const l = satLayer(layer);
    void latestDay(l, (u) => fetch(u).then((r) => r.ok)).then((d) => { setLatest(layer, d); if (d && useWorldStore.getState().day > d) setDay(d); });
  }, [layer, latest, setLatest]);
  const missing = newest != null && day > newest;

  return (
    <div className="space-y-5 p-4 text-sm text-neutral-200">
      <section aria-labelledby="hz-h">
        <div className="flex items-center justify-between">
          <h3 id="hz-h" className="text-xs font-semibold uppercase tracking-wider text-amber-400">Live hazards</h3>
          <button type="button" onClick={() => void load(lat, lon)} className="rounded border border-white/10 px-2 py-1 text-[11px] text-neutral-300 hover:bg-white/10">{loading ? 'Loading' : 'Refresh'}</button>
        </div>
        <p className="mt-1 text-[11px] text-neutral-500">Real data from Open-Meteo and USGS for {CITY_COORDS[city].label}. Updated every ten minutes.</p>
        {error && <p role="alert" className="mt-2 text-xs text-red-300">The hazard feed is not reachable, {error}.</p>}
        {data?.errors?.weather && <p className="mt-2 text-xs text-amber-300">Weather feed unavailable right now.</p>}
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-md border border-white/10 bg-white/[0.03] p-2"><div className="text-neutral-500">Temperature now</div><div className="font-mono text-lg">{data?.now?.temp != null ? `${Math.round(Number(data.now.temp))} C` : 'n/a'}</div></div>
          <div className="rounded-md border border-white/10 bg-white/[0.03] p-2"><div className="text-neutral-500">Rain now</div><div className="font-mono text-lg">{data?.now?.mm != null ? `${Number(data.now.mm).toFixed(1)} mm` : 'n/a'}</div></div>
        </div>
        <div className="mt-3 space-y-2">
          {eff.alerts.length === 0 && <p className="rounded-md border border-emerald-400/30 bg-emerald-500/10 p-2 text-xs text-emerald-200">No hazard alerts. Rain, heat and quakes are all below the watch thresholds.</p>}
          {eff.alerts.map((a, i) => (
            <p key={i} className={`rounded-md border p-2 text-xs ${LEVEL_TONE[a.level] ?? LEVEL_TONE.notice}`}>{a.text}{a.simulated ? ' This is a demo storm, not real weather.' : ''}</p>
          ))}
        </div>
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px] text-neutral-500"><span>Rain, next 24 hours{demoStorm ? ' (simulated)' : ''}</span><span>peak {peak.toFixed(1)} mm an hour</span></div>
          {eff.hours.length ? <Bars values={eff.hours.map((h) => h.mm)} max={peak} /> : <p className="text-xs text-neutral-500">No forecast yet.</p>}
        </div>
        <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-white/10 px-3 text-xs">
          <input type="checkbox" checked={demoStorm} onChange={(e) => setDemoStorm(e.target.checked)} className="h-4 w-4 accent-amber-500" />
          <span>Run a demo storm. Replaces the forecast with a simulated 12 mm an hour peak so the flood watch can be shown on a dry day.</span>
        </label>
        <div className="mt-3">
          <div className="text-[11px] text-neutral-500">Earthquakes within 500 km in the last 24 hours</div>
          {data && data.quakes.length === 0 && <p className="mt-1 text-xs text-neutral-400">None above magnitude 2.5.</p>}
          <ul className="mt-1 space-y-1 text-xs">
            {(data?.quakes ?? []).slice(0, 5).map((q, i) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{q.place}</span><span className="font-mono text-amber-300">M{q.mag.toFixed(1)}</span></li>)}
          </ul>
        </div>
      </section>

      <section aria-labelledby="sat-h" className="border-t border-white/10 pt-4">
        <h3 id="sat-h" className="text-xs font-semibold uppercase tracking-wider text-amber-400">Daily satellite imagery</h3>
        <p className="mt-1 text-[11px] text-neutral-500">Real images from NASA GIBS, new every day. Pick a day to see what the satellite saw.</p>
        <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-white/10 px-3 text-xs">
          <input type="checkbox" checked={satOn} onChange={(e) => setSatOn(e.target.checked)} className="h-4 w-4 accent-amber-500" />
          <span>Show the image on the map</span>
        </label>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Imagery layer">
          {SAT_LAYERS.map((l) => (
            <button key={l.id} type="button" aria-pressed={layer === l.id} onClick={() => { setLayer(l.id); setSatOn(true); }}
              className={`min-h-[36px] rounded-md border px-2.5 text-xs ${layer === l.id ? 'border-amber-500 bg-amber-500/15 text-amber-200' : 'border-white/10 text-neutral-300 hover:bg-white/10'}`}>{l.label}</button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-neutral-500">{sat.note}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Imagery day" value={day} min="2012-03-01" max={isoDay(-1)} onChange={(e) => { setDay(clampDay(e.target.value)); setSatOn(true); }}
            className="min-h-[36px] rounded-md border border-white/10 bg-[#111] px-2 text-xs text-neutral-100" />
          {newest && <button type="button" onClick={() => { setDay(newest); setSatOn(true); }} className="min-h-[36px] rounded-md border border-white/10 px-2 text-xs hover:bg-white/10">Newest</button>}
          <button type="button" onClick={() => { pick(-1); setSatOn(true); }} className="min-h-[36px] rounded-md border border-white/10 px-2 text-xs hover:bg-white/10">Yesterday</button>
          <button type="button" onClick={() => { pick(-7); setSatOn(true); }} className="min-h-[36px] rounded-md border border-white/10 px-2 text-xs hover:bg-white/10">7 days ago</button>
          <button type="button" onClick={() => { setDay(STORM_DAY_HINT); setLayer('truecolor'); setSatOn(true); }} className="min-h-[36px] rounded-md border border-white/10 px-2 text-xs hover:bg-white/10">Heavy rain 2022</button>
        </div>
        {missing && <p className="mt-2 text-[11px] text-amber-300">No image for this day yet. NASA has published up to {newest} for this layer. Press Newest.</p>}
        {newest === null && <p className="mt-2 text-[11px] text-amber-300">Could not reach NASA GIBS to check the newest image.</p>}
        <div className="mt-3 rounded-md border border-white/10 bg-white/[0.03] p-2 text-xs">
          <div className="text-neutral-500">Real rain recorded on {day} at {CITY_COORDS[city].label}</div>
          {rainDay ? <div className="mt-1 font-mono">{rainDay.total_mm} mm in the day, peak {rainDay.peak_mm_h} mm an hour{rainDay.peak_at ? ` around ${rainDay.peak_at.slice(-5)}` : ''}</div> : <div className="mt-1 text-neutral-500">{rainError ?? 'Loading'}</div>}
          <div className="mt-1 text-[11px] text-neutral-500">Source, Open-Meteo archive.</div>
        </div>
      </section>
    </div>
  );
}
