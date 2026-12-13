// Plain summary of the routes chosen for an incident. Pure so it can be tested.
import { routeCrosses, detourEta, type Closure } from '../realism/closures';

export interface PickLike { callsign: string; type: string; roadM?: number; etaS?: number; coords?: [number, number][] }
export interface RouteRow { callsign: string; type: string; km: number | null; etaS: number | null; detour: boolean }
export interface RouteSummary { rows: RouteRow[]; fastestS: number | null; detours: number }

export function summariseRoutes(picks: PickLike[], closures: Pick<Closure, 'lat' | 'lon' | 'r'>[]): RouteSummary {
  const rows = picks.map((p) => {
    const detour = !!p.coords && closures.some((c) => routeCrosses(p.coords!, c));
    return { callsign: p.callsign, type: p.type, km: p.roadM != null ? p.roadM / 1000 : null, etaS: p.etaS != null ? (detour ? detourEta(p.etaS) : p.etaS) : null, detour };
  });
  const etas = rows.map((r) => r.etaS).filter((x): x is number => x != null);
  return { rows, fastestS: etas.length ? Math.min(...etas) : null, detours: rows.filter((r) => r.detour).length };
}
