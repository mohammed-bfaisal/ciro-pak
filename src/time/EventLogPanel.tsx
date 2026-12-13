import { useMemo } from 'react';
import { describe, getEntries, toCsv, toJson, useJournalStore } from './journal';
import { goPast } from './timeTravel';

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/** Every event the console applied this session, newest first. Click one to see the console as it was just after it. */
export function EventLogPanel() {
  const count = useJournalStore((s) => s.count);
  const rows = useMemo(() => getEntries().slice().reverse().slice(0, 400), [count]);
  return (
    <div className="p-4 text-sm text-neutral-200">
      <p className="text-[11px] text-neutral-500">{count} events recorded with the time they happened. Showing the latest {rows.length}.</p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => download('ciro-event-log.csv', toCsv(getEntries()), 'text/csv')} className="min-h-[36px] rounded-md border border-white/10 px-3 text-xs hover:bg-white/10">Export CSV</button>
        <button type="button" onClick={() => download('ciro-event-log.json', toJson(getEntries()), 'application/json')} className="min-h-[36px] rounded-md border border-white/10 px-3 text-xs hover:bg-white/10">Export JSON</button>
      </div>
      <ul className="mt-3 space-y-1 text-xs">
        {rows.map((e) => (
          <li key={e.n}>
            <button type="button" onClick={() => goPast(e.wall)} className="flex w-full gap-2 rounded px-2 py-1 text-left hover:bg-white/10">
              <span className="font-mono text-neutral-500">{new Date(e.wall).toLocaleTimeString('en-GB', { hour12: false })}</span>
              <span className="font-semibold text-amber-300">{String(e.ev?.type ?? 'reset')}</span>
              <span className="truncate text-neutral-400">{describe(e)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
