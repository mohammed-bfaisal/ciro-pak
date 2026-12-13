import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Globe2, Satellite, Network, LayoutGrid, Map as MapIcon, Settings, Terminal, TrendingDown, TrendingUp, Minus, Volume2, VolumeX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCityStore } from '../store/cityStore';
import { useSettingsStore } from '../store/settingsStore';
import { CITY_COORDS } from '../constants/mapStyles';
import { useOpsStore } from '../ops/opsStore';
import { OfflineDemoBadge } from '../ops/OfflineDemoBadge';
import type { FeedMode } from '../ops/useOpsFeed';
import type { City } from '../types';
import { useConsoleStore } from './consoleStore';
import { SimMenu } from './SimMenu';
import { VoiceReportButton } from './VoiceReportButton';
import { derivedPressure, formatClock, shiftSeconds, worstHealth } from './format';
import { useJournalStore } from '../time/journal';

const MODE_STYLE: Record<string, string> = {
  live: 'border-red-400/60 bg-red-400/10 text-red-300',
  training: 'border-amber-500/60 bg-amber-500/10 text-amber-400',
  replay: 'border-neutral-500/60 bg-neutral-500/10 text-neutral-300',
};
const HEALTH_DOT = { ok: 'bg-emerald-400', degraded: 'bg-amber-400', down: 'bg-red-400' } as const;
const HEALTH_LABEL = { ok: 'All sources healthy', degraded: 'A source is degraded', down: 'A source is down' } as const;

/** 48 px strip across the top of the console (spec 11.2). */
const shiftHasServer = (p: { value: number }) => p.value > 0;

export function TopStrip({ feed }: { feed: FeedMode }) {
  const city = useCityStore((s) => s.city);
  const mapStyle = useSettingsStore((s) => s.mapStyle);
  const setSetting = useSettingsStore((s) => s.setSetting);
  const setCity = useCityStore((s) => s.setCity);
  const shift = useOpsStore((s) => s.shift);
  const lastAt = useOpsStore((s) => s.lastAt);
  const serverPressure = useOpsStore((s) => s.pressure);
  const incidents = useOpsStore((s) => s.incidents);
  const startedAt = useJournalStore((s) => s.startedAt);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);
  const derived = useMemo(() => derivedPressure(Object.values(incidents)), [incidents]);
  const prev = useRef(derived);
  const derivedTrend: -1 | 0 | 1 = derived > prev.current ? 1 : derived < prev.current ? -1 : 0;
  useEffect(() => { prev.current = derived; }, [derived]);
  const pressure = shiftHasServer(serverPressure) ? serverPressure : { value: derived, trend: derivedTrend };
  const sources = useOpsStore((s) => s.sources);
  const report = useOpsStore((s) => s.report);
  const soundOn = useConsoleStore((s) => s.soundOn);
  const toggleSound = useConsoleStore((s) => s.toggleSound);
  const openDrawer = useConsoleStore((s) => s.openDrawer);

  const mode = shift?.mode ?? 'live';
  const health = worstHealth(sources);
  const score = report?.score ?? shift?.score;
  const Trend = pressure.trend > 0 ? TrendingUp : pressure.trend < 0 ? TrendingDown : Minus;
  const trendColor = pressure.trend > 0 ? 'text-red-300' : pressure.trend < 0 ? 'text-emerald-300' : 'text-neutral-400';

  return (
    <header className="absolute inset-x-0 top-0 z-[35] flex h-12 items-center gap-3 border-b border-white/10 bg-[#080808]/90 px-3 backdrop-blur">
      <span className="text-sm font-bold tracking-wider text-amber-400">CIRO</span>
      {feed === 'offline-demo' ? (
        <OfflineDemoBadge />
      ) : (
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${MODE_STYLE[mode]}`}>{mode}</span>
      )}

      <select
        aria-label="City"
        value={city}
        onChange={(e) => setCity(e.target.value as City)}
        className="hidden rounded-md border border-white/10 bg-[#111] px-2 py-1 text-xs sm:block text-neutral-100 outline-none focus:border-amber-500"
      >
        {Object.entries(CITY_COORDS).filter(([key]) => key === 'karachi' || key === 'islamabad').map(([key, c]) => (
          <option key={key} value={key}>{c.label}</option>
        ))}
      </select>

      <div className="ml-auto flex items-center gap-4 text-xs text-neutral-300">
        <span title="Shift clock" className="font-mono tabular-nums">{formatClock(shift ? shiftSeconds(shift.started_at, lastAt) : (tick - startedAt) / 1000)}</span>
        <span title="City pressure" className="flex items-center gap-1.5">
          <span className="hidden text-neutral-500 sm:inline">Pressure</span>
          <span className="font-mono tabular-nums text-neutral-100">{Math.round(pressure.value)}</span>
          <Trend size={14} className={trendColor} aria-label={pressure.trend > 0 ? 'rising' : pressure.trend < 0 ? 'falling' : 'steady'} />
        </span>
        {mode === 'training' && score !== undefined && (
          <span title="Training score" className="flex items-center gap-1.5">
            <span className="text-neutral-500">Score</span>
            <span className="font-mono tabular-nums text-amber-300">{Math.round(score)}</span>
          </span>
        )}
        <span title={HEALTH_LABEL[health]} className="flex items-center" role="img" aria-label={HEALTH_LABEL[health]}>
          <span className={`h-2.5 w-2.5 rounded-full ${HEALTH_DOT[health]}`} />
        </span>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Mute sound' : 'Turn sound on'}
          className="hidden rounded-md p-1.5 text-neutral-300 hover:bg-white/10 md:block"
        >
          {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <button type="button" onClick={() => openDrawer('trace')} aria-label="Agent trace" className="hidden h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10 md:flex">
          <Terminal size={16} />
        </button>
        <button type="button" onClick={() => openDrawer('world')} aria-label="Hazards and satellite" title="Live hazards and daily satellite imagery" className="flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10">
          <Satellite size={16} />
        </button>
        <button type="button" onClick={() => openDrawer('system')} aria-label="System view" title="System view, the live backend" className="hidden h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10 md:flex">
          <Network size={16} />
        </button>
        <Link to="/report" aria-label="After-action report" title="After-action report" className="flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10">
          <FileText size={16} />
        </Link>
        <VoiceReportButton />
        <SimMenu />
        <button type="button" onClick={() => setSetting('mapStyle', mapStyle === 'dark' ? 'satellite' : 'dark')} aria-label={mapStyle === 'dark' ? 'Switch to satellite map' : 'Switch to dark map'} title={mapStyle === 'dark' ? 'Satellite imagery' : 'Dark map'} className="flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10">
          {mapStyle === 'dark' ? <Globe2 size={16} /> : <MapIcon size={16} />}
        </button>
        <button type="button" onClick={() => openDrawer('options')} aria-label="All options" title="All options" className="flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10">
          <LayoutGrid size={16} />
        </button>
        <button type="button" onClick={() => openDrawer('settings')} aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-white/10">
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}
