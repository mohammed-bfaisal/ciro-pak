// Plain summary of the routes chosen for an incident. Pure so it can be tested.
import { routeCrosses, detourEta, type Closure } from '../realism/closures';

export interface PickLike { callsign: string; type: string; straightM?: number; roadM?: number; etaS?: number; coords?: [number, number][] }
export interface RouteRow { callsign: string; type: string; km: number | null; etaS: number | null; detour: boolean; road: boolean }

const URBAN_SPEED_MPS = 8;
export interface RouteSummary { rows: RouteRow[]; fastestS: number | null; detours: number }

export function summariseRoutes(picks: PickLike[], closures: Pick<Closure, 'lat' | 'lon' | 'r'>[]): RouteSummary {
  const rows = picks.map((p) => {
    const detour = !!p.coords && closures.some((c) => routeCrosses(p.coords!, c));
    const road = p.roadM != null;
    const m = p.roadM ?? p.straightM;
    const eta = p.etaS ?? (p.straightM != null ? p.straightM / URBAN_SPEED_MPS : undefined);
    return { callsign: p.callsign, type: p.type, km: m != null ? m / 1000 : null, etaS: eta != null ? (detour ? detourEta(eta) : eta) : null, detour, road };
  });
  const etas = rows.map((r) => r.etaS).filter((x): x is number => x != null);
  return { rows, fastestS: etas.length ? Math.min(...etas) : null, detours: rows.filter((r) => r.detour).length };
}
