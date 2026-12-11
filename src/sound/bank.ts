// Sound bank (spec 11.8). Every sound is synthesised here with the Web Audio API, so there is no
// third party audio file and nothing to license (FR-SND-001). Each recipe is under 600 ms except the alarm.

export type SoundName = 'newIncident' | 'callConnected' | 'dispatch' | 'arrived' | 'tick' | 'alarm' | 'shutter';

export interface Tone { freq: number; start: number; dur: number; type?: OscillatorType; gain?: number; slideTo?: number }
export interface Recipe { tones: Tone[]; noise?: { start: number; dur: number; gain: number } }

export const RECIPES: Record<SoundName, Recipe> = {
  newIncident: { tones: [{ freq: 880, start: 0, dur: 0.16, type: 'sine', gain: 0.22 }, { freq: 660, start: 0.2, dur: 0.2, type: 'sine', gain: 0.22 }] },
  callConnected: { tones: [{ freq: 300, start: 0, dur: 0.05, type: 'square', gain: 0.12 }, { freq: 520, start: 0.07, dur: 0.06, type: 'square', gain: 0.1 }] },
  dispatch: { tones: [{ freq: 220, start: 0, dur: 0.22, type: 'triangle', gain: 0.28 }] },
  arrived: { tones: [{ freq: 1046, start: 0, dur: 0.32, type: 'sine', gain: 0.16 }, { freq: 1568, start: 0.06, dur: 0.3, type: 'sine', gain: 0.08 }] },
  tick: { tones: [{ freq: 1800, start: 0, dur: 0.03, type: 'square', gain: 0.07 }] },
  alarm: { tones: [{ freq: 740, start: 0, dur: 0.45, type: 'sawtooth', gain: 0.16, slideTo: 520 }, { freq: 740, start: 0.5, dur: 0.45, type: 'sawtooth', gain: 0.16, slideTo: 520 }] },
  shutter: { tones: [{ freq: 2400, start: 0, dur: 0.02, type: 'square', gain: 0.08 }], noise: { start: 0.03, dur: 0.07, gain: 0.08 } },
};

/** Longest end time of a recipe in seconds. Used by tests to hold the length rules. */
export function recipeLength(r: Recipe): number {
  const ends = r.tones.map((t) => t.start + t.dur);
  if (r.noise) ends.push(r.noise.start + r.noise.dur);
  return Math.max(...ends);
}

let ctx: AudioContext | null = null;
let lastPlayed: Partial<Record<SoundName, number>> = {};

export function play(name: SoundName, opts: { muted: boolean; now?: () => number } = { muted: false }): boolean {
  if (opts.muted) return false;
  const nowMs = (opts.now ?? Date.now)();
  // A burst of the same sound inside 120 ms is one sound. Many events can land in a single frame.
  if (nowMs - (lastPlayed[name] ?? -1e9) < 120) return false;
  lastPlayed = { ...lastPlayed, [name]: nowMs };
  try {
    const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
    const Ctor = AC.AudioContext ?? AC.webkitAudioContext;
    if (!Ctor) return false;
    ctx = ctx ?? new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    const r = RECIPES[name];
    for (const t of r.tones) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = t.type ?? 'sine';
      o.frequency.setValueAtTime(t.freq, t0 + t.start);
      if (t.slideTo) o.frequency.linearRampToValueAtTime(t.slideTo, t0 + t.start + t.dur);
      g.gain.setValueAtTime(0.0001, t0 + t.start);
      g.gain.exponentialRampToValueAtTime(t.gain ?? 0.15, t0 + t.start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + t.start + t.dur);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + t.start);
      o.stop(t0 + t.start + t.dur + 0.02);
    }
    if (r.noise) {
      const len = Math.floor(ctx.sampleRate * r.noise.dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = r.noise.gain;
      src.buffer = buf;
      src.connect(g).connect(ctx.destination);
      src.start(t0 + r.noise.start);
    }
    return true;
  } catch {
    return false;
  }
}

const KEY = 'ciro.sound.on';
/** FR-SND-002. Remembered per browser. Default on in Training, off in Live. */
export function loadSoundPref(mode: string | undefined): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch { /* storage can be blocked */ }
  return mode !== 'live';
}
export function saveSoundPref(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ }
}
export function hasSoundPref(): boolean {
  try { return localStorage.getItem(KEY) !== null; } catch { return false; }
}
