// Pure rules for the live call card (spec 11.4).
import type { Incident } from '../ops/types';

export const LIVE_WINDOW_S = 22;
export const FIELD_KEYS = ['type', 'location', 'injured', 'hazards'] as const;

export interface CardCall { id: string; started_at: string; from_masked?: string; partial: string; final?: { text: string; lang: string } }

/** The newest call that started within the live window. Null when the line is quiet. */
export function liveCall(calls: Record<string, { stub: { id: string; started_at: string; from_masked?: string }; partial: string; final?: { text: string; lang: string } }>, lastAt: string | null): CardCall | null {
  if (!lastAt) return null;
  const now = Date.parse(lastAt);
  const list = Object.values(calls)
    .map((c) => ({ id: c.stub.id, started_at: c.stub.started_at, from_masked: c.stub.from_masked, partial: c.partial, final: c.final }))
    .filter((c) => now - Date.parse(c.started_at) <= LIVE_WINDOW_S * 1000)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  return list[0] ?? null;
}

/** Mask the caller number so only the last 3 digits show. */
export function maskNumber(n: string | undefined): string {
  if (!n) return 'Unknown caller';
  const digits = n.replace(/\D/g, '');
  return digits.length >= 3 ? `*** *** ${digits.slice(-3)}` : '*** ***';
}

/** Words of the transcript to show. Partials show as they are, a final reveals word by word. */
export function visibleText(call: CardCall, msSinceFinal: number, wordsPerSecond = 7): string {
  if (!call.final) return call.partial;
  const words = call.final.text.split(/\s+/);
  const n = Math.min(words.length, Math.max(0, Math.floor((msSinceFinal / 1000) * wordsPerSecond)));
  return words.slice(0, Math.max(n, call.partial ? call.partial.split(/\s+/).length : 0)).join(' ');
}

export type FieldState = { key: string; value: string | null; confidence: number | null };

/** Four fixed rows. Unknown ones stay empty so the card shows what is still missing. */
export function fieldRows(incident: Incident | undefined): FieldState[] {
  return FIELD_KEYS.map((key) => {
    const f = incident?.extracted?.[key];
    return { key, value: f?.value ?? null, confidence: f?.confidence ?? null };
  });
}

export function confidenceTone(c: number | null): 'unknown' | 'low' | 'ok' {
  if (c === null) return 'unknown';
  return c < 0.6 ? 'low' : 'ok';
}
