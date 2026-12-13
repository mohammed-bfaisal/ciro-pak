// Incident commander agent on the orchestrator. It streams its trace as server sent events.
// Resolves the final event, or null when the backend or the model is not reachable, so callers keep their fallback.
import { apiUrl, getConfiguredApiBaseUrl } from './client';

export interface CommanderDispatch {
  unit_id: string; unit_type: string; callsign: string; why: string;
  straight_km: number; road_km: number | null; eta_min: number | null; coords?: [number, number][] | null;
}
type A = { agent?: string };
export type CommanderEvent =
  | (A & { type: 'start'; model?: string; planned?: string[] })
  | (A & { type: 'spawn'; parent?: string; task: string })
  | (A & { type: 'agent_done'; steps: number; source: 'gemini' | 'code'; result: Record<string, unknown> })
  | (A & { type: 'thought'; text: string })
  | (A & { type: 'note'; text: string })
  | (A & { type: 'tool_call'; step: number; name: string; args: Record<string, unknown>; why: string })
  | (A & { type: 'tool_result'; step: number; name: string; result: Record<string, unknown> })
  | (A & { type: 'dispatch' } & CommanderDispatch)
  | (A & { type: 'flag'; text: string })
  | (A & { type: 'verifier'; approve: boolean; concerns: string[]; provider: string })
  | (A & { type: 'final'; provider: 'gemini' | 'agent' | 'fallback'; fallbackReason?: string; model?: string; dispatches: CommanderDispatch[];
      flags: string[]; uncovered?: string[]; summary?: string; steps?: number; seconds?: number; agents?: string[]; stored_in?: string });

export type CommanderFinal = Extract<CommanderEvent, { type: 'final' }>;

/** Splits a text/event-stream body into JSON events. Exported for tests. */
export function parseSse(buffer: string): { events: CommanderEvent[]; rest: string } {
  const events: CommanderEvent[] = [];
  const chunks = buffer.split('\n\n');
  const rest = chunks.pop() ?? '';
  for (const c of chunks) {
    const data = c.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (!data) continue;
    try { events.push(JSON.parse(data) as CommanderEvent); } catch { /* skip a broken line */ }
  }
  return { events, rest };
}

export async function runCommander(snapshot: Record<string, unknown>, onEvent: (e: CommanderEvent) => void, timeoutMs = 60000): Promise<CommanderFinal | null> {
  const base = getConfiguredApiBaseUrl();
  if (!base) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const token = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim();
    const res = await fetch(apiUrl('/api/agent/respond', base), {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { 'X-API-Token': token } : {}) },
      body: JSON.stringify(snapshot),
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let final: CommanderFinal | null = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (value) buf += dec.decode(value, { stream: true });
      const { events, rest } = parseSse(done ? buf + '\n\n' : buf);
      buf = rest;
      for (const e of events) { onEvent(e); if (e.type === 'final') final = e; }
      if (done) break;
    }
    return final && final.provider !== 'fallback' ? final : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
