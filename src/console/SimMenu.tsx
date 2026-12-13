import { Siren } from 'lucide-react';
import { SCENARIOS } from './scenarios';
import { triggerRepeatCaller, triggerScenario } from './sim';
import { playSampleVoiceReport } from './voiceSample';
import { startSurge } from '../realism/surge';
import { useSimStore } from './simStore';

/** Button beside Settings. Opens the list of incidents that can be induced on command. */
export function SimMenu() {
  const open = useSimStore((s) => s.menuOpen);
  const mode = useSimStore((s) => s.autoMode);
  const setMenu = useSimStore((s) => s.setMenu);
  return (
    <div className="relative">
      <button type="button" onClick={() => setMenu(!open)} aria-expanded={open} aria-label="Simulate incidents" title="Simulate incidents" className="flex h-11 w-11 items-center justify-center rounded-md text-amber-400 hover:bg-white/10">
        <Siren size={16} />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenu(false)} />
          <div role="menu" className="absolute right-0 top-12 z-40 w-72 rounded-lg border border-white/15 bg-[#111] p-1.5 shadow-2xl">
            <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Simulate an incident</p>
            {SCENARIOS.map((s) => (
              <button key={s.id} type="button" role="menuitem" onClick={() => { triggerScenario(s.id); setMenu(false); }} className="flex min-h-11 w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs text-neutral-100 hover:bg-white/10">
                <span>{s.label}</span>
                {s.cctv && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">CCTV flow</span>}
              </button>
            ))}
            <button type="button" role="menuitem" onClick={() => { triggerRepeatCaller(); setMenu(false); }} className="flex min-h-11 w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs text-neutral-100 hover:bg-white/10"><span>Another caller, same incident</span><span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-sky-300">Merge</span></button>
            <button type="button" role="menuitem" onClick={() => { startSurge(); setMenu(false); }} className="flex min-h-11 w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs text-neutral-100 hover:bg-white/10"><span>Surge, 10 calls in 12 seconds</span><span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-red-300">Stress</span></button>
            <button type="button" role="menuitem" onClick={() => { playSampleVoiceReport(); setMenu(false); }} className="flex min-h-11 w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs text-neutral-100 hover:bg-white/10"><span>Urdu voice report, sample clip</span><span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">No mic</span></button>
            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Auto response to every incident</p>
            <div role="radiogroup" aria-label="Auto response" className="flex gap-1 px-1.5 pb-1">
              {([['off', 'Off'], ['rules', 'Rules'], ['agents', 'Agents']] as const).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => useSimStore.getState().set({ autoMode: k })} className={`min-h-11 flex-1 rounded-md text-xs font-semibold ${mode === k ? 'bg-amber-500 text-black' : 'bg-[#1a1a1a] text-neutral-300 hover:bg-[#222]'}`}>{l}</button>
              ))}
            </div>
            <p className="px-2 pb-1 pt-1.5 text-[11px] text-neutral-500">Each click adds a new incident. Calls are scripted and marked simulated.</p>
          </div>
        </>
      )}
    </div>
  );
}
