import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { LIVE_FEED_OFF, type FeedMode } from '../ops/useOpsFeed';

const SOURCE_NOTE: Record<string, string> = {
  routing: 'Routing estimate only',
  camera: 'Camera offline',
  cameras: 'Camera offline',
  weather: 'Weather unavailable',
  asr: 'Speech to text is on fallback',
  llm: 'Language model is on fallback',
};

/** Strip of plain state messages under the top strip (spec 11.11). Never covers the map centre. */
export function StateBanners({ feed }: { feed: FeedMode }) {
  const sources = useOpsStore((s) => s.sources);
  const gap = useOpsStore((s) => s.gap);
  const notes = useMemo(
    () => Object.entries(sources).filter(([, st]) => st !== 'ok').map(([k, st]) => `${SOURCE_NOTE[k] ?? `${k} ${st}`}`),
    [sources],
  );
  const lines: { key: string; tone: 'info' | 'warn'; text: string }[] = [];
  if (feed === 'offline-demo') lines.push({ key: 'off', tone: 'warn', text: LIVE_FEED_OFF ? 'This host has no live socket feed. Playing the recorded demo shift. Agents, routing, cameras and voice run live.' : 'Orchestrator offline. Playing the offline demo shift and retrying in the background.' });
  if (gap) lines.push({ key: 'gap', tone: 'warn', text: 'Some events were missed. The console is catching up.' });
  notes.forEach((n) => lines.push({ key: n, tone: 'warn', text: n }));
  if (lines.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[10.5rem] z-0 flex flex-col items-center gap-1 pt-1 md:top-12" role="status">
      {lines.map((l) => (
        <p key={l.key} className="pointer-events-auto rounded-full border border-amber-500/40 bg-[#111]/90 px-3 py-1 text-[11px] text-amber-300 md:ml-80">{l.text}</p>
      ))}
    </div>
  );
}
