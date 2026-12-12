// Interpolates unit positions between 1 Hz updates (FR-MAP-001, EC-02).
// On a route the unit moves along the polyline by distance. Without a route it eases in a straight line.
import { buildRoute, pointAt, projectOnRoute, type LngLat, type Route } from './geometry';

export const GLIDE_MS = 1000;

interface Track {
  route: Route | null;
  routeKey: string | null;
  // distance mode
  fromDist: number;
  toDist: number;
  // free mode
  fromPos: LngLat;
  toPos: LngLat;
  start: number;
  bearing: number;
  pos: LngLat;
  moving: boolean;
}

export interface UnitFrame {
  id: string;
  pos: LngLat;
  bearing: number;
}

const ease = (t: number) => 1 - (1 - t) * (1 - t);

export class UnitAnimator {
  private tracks = new Map<string, Track>();

  /** Feed a new server position. `routeKey` identifies the route so it is only rebuilt when it changes. */
  update(id: string, pos: LngLat, now: number, route?: LngLat[] | null, routeKey?: string | null): void {
    let t = this.tracks.get(id);
    if (!t) {
      t = { route: null, routeKey: null, fromDist: 0, toDist: 0, fromPos: pos, toPos: pos, start: now, bearing: 0, pos, moving: false };
      this.tracks.set(id, t);
    }
    const cur = this.sample(t, now);
    if (route && route.length > 1) {
      if (t.routeKey !== (routeKey ?? null) || !t.route) {
        t.route = buildRoute(route);
        t.routeKey = routeKey ?? null;
        t.fromDist = projectOnRoute(t.route, cur.pos);
      } else {
        t.fromDist = this.distNow(t, now);
      }
      t.toDist = projectOnRoute(t.route, pos);
    } else {
      t.route = null;
      t.routeKey = null;
      t.fromPos = cur.pos;
      t.toPos = pos;
    }
    t.start = now;
    t.moving = true;
  }

  remove(id: string): void {
    this.tracks.delete(id);
  }

  get size(): number {
    return this.tracks.size;
  }

  /** True while any unit is still easing. The renderer can skip frames when this is false. */
  get active(): boolean {
    for (const t of this.tracks.values()) if (t.moving) return true;
    return false;
  }

  frames(now: number): UnitFrame[] {
    const out: UnitFrame[] = [];
    for (const [id, t] of this.tracks) {
      const s = this.sample(t, now);
      t.pos = s.pos;
      t.bearing = s.bearing;
      if (now - t.start >= GLIDE_MS) t.moving = false;
      out.push({ id, pos: s.pos, bearing: s.bearing });
    }
    return out;
  }

  private progress(t: Track, now: number): number {
    return ease(Math.min(1, Math.max(0, (now - t.start) / GLIDE_MS)));
  }

  private distNow(t: Track, now: number): number {
    return t.fromDist + (t.toDist - t.fromDist) * this.progress(t, now);
  }

  private sample(t: Track, now: number): { pos: LngLat; bearing: number } {
    const p = this.progress(t, now);
    if (t.route) return pointAt(t.route, this.distNow(t, now));
    const pos: LngLat = [t.fromPos[0] + (t.toPos[0] - t.fromPos[0]) * p, t.fromPos[1] + (t.toPos[1] - t.fromPos[1]) * p];
    const moved = Math.abs(t.toPos[0] - t.fromPos[0]) + Math.abs(t.toPos[1] - t.fromPos[1]) > 1e-9;
    if (!moved) return { pos, bearing: t.bearing };
    const dx = (t.toPos[0] - t.fromPos[0]) * Math.cos((t.toPos[1] * Math.PI) / 180);
    const dy = t.toPos[1] - t.fromPos[1];
    return { pos, bearing: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 };
  }
}
