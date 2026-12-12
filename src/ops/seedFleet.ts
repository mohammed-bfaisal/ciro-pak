// The live stream from the orchestrator does not carry the fleet, so the console seeds it when it connects.
// Units come from fleet.json (real OpenStreetMap stations, one unit each) and, for Karachi, the units of the
// bundled training shift, so the agents have a real choice between units of the same type.
import fleet from './fleet.json';
import offline from './offlineShift.json';
import { useOpsStore } from './opsStore';
import type { UnitDelta } from './types';

type Raw = { id: string; type: string; callsign: string; status: string; position: { lat: number; lon: number } };

export function liveFleet(city: string): UnitDelta[] {
  const out = new Map<string, UnitDelta>();
  const stations = (fleet as { fleet: Record<string, Raw[]> }).fleet[city] ?? [];
  for (const u of stations) out.set(u.id, { id: u.id, type: u.type, callsign: u.callsign, status: 'available', position: u.position } as UnitDelta);
  if (city === 'karachi') {
    for (const e of (offline as { events: { t: number; event: { type: string; unit?: Raw } }[] }).events) {
      if (e.t <= 3 && e.event.type === 'unit.updated' && e.event.unit) {
        const u = e.event.unit;
        out.set(u.id, { id: u.id, type: u.type, callsign: u.callsign, status: 'available', position: u.position } as UnitDelta);
      }
    }
  }
  return [...out.values()];
}

/** Adds the city's units that are not on the map yet. Returns how many were added. */
export function seedFleet(city: string): number {
  const have = useOpsStore.getState().units;
  let n = 0;
  for (const u of liveFleet(city)) {
    if (have[u.id]) continue;
    useOpsStore.getState().applyLocal({ type: 'unit.updated', unit: u });
    n += 1;
  }
  return n;
}
