// Plays a bundled shift file into the ops store (FR-MODE-005, Training and offline demo).
// The events are already pre-computed. The player only decides when each one is delivered.
import offline from './offlineShift.json';
import type { OpsEvent } from './types';

export interface ShiftFile {
  name: string;
  label: string;
  duration_s: number;
  events: Array<{ t: number; event: OpsEvent }>;
}

export const OFFLINE_SHIFT = offline as unknown as ShiftFile;

export interface ShiftPlayer {
  start: () => void;
  stop: () => void;
  setSpeed: (speed: number) => void;
  readonly playing: boolean;
}

interface Scheduler {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

/**
 * Delivers each event at (t / speed) seconds of wall clock time after start().
 * A speed change keeps the shift clock where it is. `onEnd` runs after the last event.
 */
export function createShiftPlayer(
  shift: ShiftFile,
  apply: (ev: OpsEvent) => void,
  opts: { speed?: number; onEnd?: () => void; scheduler?: Scheduler; now?: () => number } = {},
): ShiftPlayer {
  const sched: Scheduler = opts.scheduler ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id as never) };
  const now = opts.now ?? (() => Date.now());
  let speed = opts.speed ?? 1;
  let index = 0;
  let timer: unknown = null;
  let playing = false;
  let shiftClock = 0; // shift seconds elapsed at `anchorWall`
  let anchorWall = 0;

  const shiftNow = () => shiftClock + ((now() - anchorWall) / 1000) * speed;

  function schedule() {
    if (!playing) return;
    if (index >= shift.events.length) {
      playing = false;
      opts.onEnd?.();
      return;
    }
    const wait = Math.max(0, ((shift.events[index].t - shiftNow()) / speed) * 1000);
    timer = sched.setTimeout(() => {
      // Deliver everything that is due, then wait for the next.
      const t = shiftNow();
      while (index < shift.events.length && shift.events[index].t <= t + 1e-6) {
        apply(shift.events[index].event);
        index += 1;
      }
      schedule();
    }, wait);
  }

  return {
    start() {
      if (playing) return;
      playing = true;
      anchorWall = now();
      schedule();
    },
    stop() {
      if (timer !== null) sched.clearTimeout(timer);
      timer = null;
      if (playing) {
        shiftClock = shiftNow();
        playing = false;
      }
    },
    setSpeed(next) {
      const was = playing;
      if (was) {
        if (timer !== null) sched.clearTimeout(timer);
        shiftClock = shiftNow();
        anchorWall = now();
      }
      speed = Math.min(8, Math.max(0.25, next));
      if (was) schedule();
    },
    get playing() {
      return playing;
    },
  };
}
