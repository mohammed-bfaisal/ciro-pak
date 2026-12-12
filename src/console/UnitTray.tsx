import { useMemo } from 'react';
import { useOpsStore } from '../ops/opsStore';
import type { UnitDelta, UnitType } from '../ops/types';
import { useConsoleStore } from './consoleStore';
import { UNIT_COLORS } from './theme';

const GROUP_LABEL: Record<UnitType, string> = {
  ambulance: 'Ambulance', fire_truck: 'Fire', rescue_team: 'Rescue', police_unit: 'Police', water_tanker: 'Water', medical_outreach: 'Outreach',
};
const ORDER: UnitType[] = ['ambulance', 'fire_truck', 'rescue_team', 'police_unit', 'water_tanker', 'medical_outreach'];
const free = (u: UnitDelta) => !u.status || u.status === 'available' || u.status === 'returning';

/** Bottom tray, 88 px tall. Units are grouped by type. Tap a chip, then an incident, or drag a chip onto a card. */
export function UnitTray({ className = '' }: { className?: string }) {
  const units = useOpsStore((s) => s.units);
  const selected = useConsoleStore((s) => s.selectedUnitId);
  const selectUnit = useConsoleStore((s) => s.selectUnit);
  const notice = useConsoleStore((s) => s.notice);

  const groups = useMemo(() => {
    const out = new Map<UnitType, UnitDelta[]>();
    Object.values(units).forEach((u) => {
      const t = (u.type ?? 'rescue_team') as UnitType;
      out.set(t, [...(out.get(t) ?? []), u]);
    });
    return ORDER.filter((t) => out.has(t)).map((t) => ({ type: t, units: out.get(t)!.sort((a, b) => (a.callsign ?? a.id).localeCompare(b.callsign ?? b.id)) }));
  }, [units]);

  return (
    <footer className={`flex items-stretch gap-4 overflow-x-auto px-3 py-2 ${className}`} aria-label="Unit tray">
      {groups.length === 0 && <p className="self-center text-xs text-neutral-500">No units on shift.</p>}
      {groups.map((g) => (
        <div key={g.type} className="flex shrink-0 flex-col justify-center gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: UNIT_COLORS[g.type] }}>
            {GROUP_LABEL[g.type]} {g.units.filter(free).length}/{g.units.length}
          </span>
          <div className="flex gap-1.5">
            {g.units.map((u) => {
              const isFree = free(u);
              const on = selected === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  draggable={isFree}
                  disabled={!isFree}
                  onDragStart={(e) => { e.dataTransfer.setData('text/unit', u.id); e.dataTransfer.effectAllowed = 'move'; selectUnit(u.id); }}
                  onClick={() => selectUnit(on ? null : u.id)}
                  aria-pressed={on}
                  title={isFree ? 'Tap, then tap an incident. Or drag onto one.' : (u.status ?? '').replace('_', ' ')}
                  className={`min-h-[44px] min-w-[44px] rounded-md border px-2 py-1 font-mono text-[11px] transition ${
                    on ? 'border-amber-400 bg-amber-500/20 text-amber-200' : isFree ? 'border-white/15 bg-[#111] text-neutral-100 hover:bg-[#1a1a1a]' : 'border-white/5 bg-[#0d0d0d] text-neutral-500'
                  }`}
                >
                  {u.callsign ?? u.id}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {notice && <p role="status" className="ml-auto self-center rounded-md border border-red-400/40 bg-red-400/10 px-2 py-1 text-xs text-red-300">{notice}</p>}
    </footer>
  );
}
