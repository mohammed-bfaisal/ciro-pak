// The live stream from the orchestrator does not carry the fleet, so the console seeds it when it connects.
// Every unit sits at a real OpenStreetMap station (fire stations, police stations, Edhi, Chhipa, Aman and JDC
// ambulance centres, Rescue 1122, major hospitals). How many units each station has is a simulation assumption.
import fleet from './fleet.json';
import { useOpsStore } from './opsStore';
import type { UnitDelta } from './types';

type Raw = { id: string; type: string; callsign: string; status: string; station?: string; position: { lat: number; lon: number } };

export function liveFleet(city: string): UnitDelta[] {
  const stations = (fleet as unknown as { fleet: Record<string, Raw[]> }).fleet[city] ?? [];
  return stations.map((u) => ({ id: u.id, type: u.type, callsign: u.callsign, status: 'available', position: u.position, station: u.station }) as UnitDelta);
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
