import { useEffect } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { useCityStore } from '../store/cityStore';
import { useConsoleStore } from '../console/consoleStore';
import { HOSPITALS } from '../console/hospitals';
import { isViewing } from '../time/journal';
import type { LngLat } from '../console/units/geometry';
import { CLOSURE_RADIUS_M, detourEta, routeCrosses, useClosureStore } from './closures';
import { chooseHospital, useBedStore } from './hospitalBeds';

const mins = (s: number) => Math.round(s / 60);

/** Watches the ops state. Flood incidents close roads, new routes through a closure take a detour, ambulances take ER beds and divert when the nearest one is full. */
export function useRealism(): void {
  useEffect(() => {
    const seen = new Set<string>();
    const check = () => {
      if (isViewing()) return;
      const st = useOpsStore.getState();
      const closures = useClosureStore.getState();
      for (const inc of Object.values(st.incidents)) {
        const open = inc.status !== 'resolved' && inc.status !== 'dismissed';
        if (inc.type === 'flood' && inc.location && open) closures.add({ id: `cl-${inc.id}`, incidentId: inc.id, lat: inc.location.lat, lon: inc.location.lon, r: CLOSURE_RADIUS_M });
        else if (!open) closures.remove(inc.id);
      }
      for (const a of Object.values(st.assignments)) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        const inc = st.incidents[a.incident_id];
        const unit = st.units[a.unit_id];
        const label = unit?.callsign ?? a.unit_id;
        const notice = useConsoleStore.getState().setNotice;
        const coords = (a.route_geojson as { coordinates?: LngLat[] } | undefined)?.coordinates;
        const hit = coords && useClosureStore.getState().closures.find((c) => c.incidentId !== a.incident_id && routeCrosses(coords, c));
        if (hit) {
          const eta = detourEta(a.eta_s);
          useOpsStore.getState().applyLocal({ type: 'assignment.created', assignment: { ...a, eta_s: eta } });
          notice(`${label} avoids a flooded road, detour adds ${mins(eta - a.eta_s)} min, ETA ${mins(eta)} min. Closure is simulated.`);
        }
        if (unit?.type === 'ambulance' && inc?.location) {
          const city = useCityStore.getState().city;
          const pick = chooseHospital(HOSPITALS.filter((h) => h.city === city), inc.location.lat, inc.location.lon, useBedStore.getState().taken);
          if (pick) {
            useBedStore.getState().admit(pick.chosen.id, { assignmentId: a.id, unitId: a.unit_id, to: pick.chosen.name, divertedFrom: pick.skipped?.name, at: Date.now() });
            if (pick.skipped) notice(`${label} diverted from ${pick.skipped.name}, ER full, to ${pick.chosen.name}. Bed counts are simulated.`);
          }
        }
      }
    };
    check();
    return useOpsStore.subscribe(check);
  }, []);
}
