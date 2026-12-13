// What the backend is doing right now, built only from real events. The commander stream feeds it
// (see autoResponse), and a health poll fills in which services answer. Nothing here is invented.
import { create } from 'zustand';
import type { CommanderEvent } from '../api/commander';
import { apiUrl, getConfiguredApiBaseUrl } from '../api/client';

export type NodeId = 'console' | 'backend' | 'commander' | 'intel' | 'fire_truck' | 'ambulance' | 'police_unit' | 'other' | 'verifier'
  | 'gemini' | 'routes' | 'cameras' | 'firestore' | 'bigquery';
export type Health = 'ok' | 'down' | 'unknown';

export interface AgentStat { steps: number; source?: 'gemini' | 'code'; startedAt?: number; doneAt?: number }
export interface FeedItem { at: number; node: NodeId; text: string }
export interface RunInfo { seconds?: number; agents: number; model?: string; dispatches: number; storedIn: string[]; provider: string }
export interface HealthState { backend: Health; gemini: Health; firestore: Health; bigquery: Health; model?: string; host?: string; checkedAt?: number }

const AGENT_NODES: NodeId[] = ['commander', 'intel', 'fire_truck', 'ambulance', 'police_unit', 'other', 'verifier'];
const SPECIALIST_NODES = ['fire_truck', 'ambulance', 'police_unit'];

/** The node an agent id belongs to. Specialists of other unit types share the "other" node. */
export function nodeOfAgent(agent?: string): NodeId {
  if (!agent || agent === 'commander') return 'commander';
  if (agent === 'intel') return 'intel';
  if (agent === 'verifier') return 'verifier';
  if (agent.startsWith('specialist:')) { const t = agent.slice(11); return SPECIALIST_NODES.includes(t) ? (t as NodeId) : 'other'; }
  return 'other';
}

export const EDGE = {
  consoleBackend: 'console-backend',
  backendCommander: 'backend-commander',
  commander: (n: NodeId) => `commander-${n}`,
  gemini: (n: NodeId) => `gemini-${n}`,
  routes: (n: NodeId) => `routes-${n}`,
  intelCameras: 'intel-cameras',
  camerasGemini: 'cameras-gemini',
  backendFirestore: 'backend-firestore',
  backendBigquery: 'backend-bigquery',
} as const;

interface SystemState {
  nodeAt: Partial<Record<NodeId, number>>;
  edgeAt: Record<string, number>;
  agents: Partial<Record<NodeId, AgentStat>>;
  feed: FeedItem[];
  running: boolean;
  runs: number;
  toolCalls: number;
  lastRun: RunInfo | null;
  health: HealthState;
  noteEvent: (e: CommanderEvent, now?: number) => void;
  refreshHealth: () => Promise<void>;
  reset: () => void;
}

const FEED_MAX = 14;
const blank = { nodeAt: {}, edgeAt: {}, agents: {}, feed: [] as FeedItem[], running: false, runs: 0, toolCalls: 0, lastRun: null as RunInfo | null };

function describe(e: CommanderEvent): string | null {
  switch (e.type) {
    case 'start': return `Commander took the incident${e.model ? ` on ${e.model}` : ''}`;
    case 'spawn': return `Spawned a ${nodeOfAgent(e.agent).replace('_', ' ')} agent`;
    case 'tool_call': return `Called ${e.name}`;
    case 'dispatch': return `Dispatched ${e.callsign}`;
    case 'verifier': return e.approve ? 'Verifier cleared the plan' : 'Verifier raised concerns';
    case 'agent_done': return `Finished in ${e.steps} steps${e.source === 'code' ? ', code fallback' : ''}`;
    case 'final': return e.provider === 'fallback' ? `Fell back, ${e.fallbackReason ?? 'unavailable'}` : 'Run finished';
    default: return null;
  }
}

export const useSystemStore = create<SystemState>((set, get) => ({
  ...blank,
  health: { backend: 'unknown', gemini: 'unknown', firestore: 'unknown', bigquery: 'unknown' },
  reset: () => set({ ...blank }),
  noteEvent: (e, now = Date.now()) => set((s) => {
    const nodeAt = { ...s.nodeAt }; const edgeAt = { ...s.edgeAt }; const agents = { ...s.agents };
    let { running, runs, toolCalls, lastRun } = s;
    const node = nodeOfAgent(e.agent);
    const touch = (n: NodeId) => { nodeAt[n] = now; };
    const wire = (id: string) => { edgeAt[id] = now; };
    switch (e.type) {
      case 'start':
        running = true; runs += 1; lastRun = null;
        for (const k of Object.keys(agents)) delete agents[k as NodeId];
        touch('console'); touch('backend'); touch('commander'); wire(EDGE.consoleBackend); wire(EDGE.backendCommander);
        wire(EDGE.gemini('commander')); touch('gemini');
        break;
      case 'spawn':
        touch(node); touch('commander'); wire(EDGE.commander(node));
        agents[node] = { steps: 0, startedAt: now };
        break;
      case 'thought': case 'note':
        touch(node); touch('gemini'); wire(EDGE.gemini(node));
        break;
      case 'tool_call':
        toolCalls += 1; touch(node); touch('gemini'); wire(EDGE.gemini(node));
        if (agents[node]) agents[node] = { ...agents[node]!, steps: agents[node]!.steps + 1 };
        if (e.name === 'get_road_route') { touch('routes'); wire(EDGE.routes(node)); }
        if (e.name === 'check_cameras') { touch('cameras'); wire(EDGE.intelCameras); wire(EDGE.camerasGemini); }
        break;
      case 'tool_result': touch(node); break;
      case 'dispatch': touch('commander'); touch('console'); wire(EDGE.consoleBackend); break;
      case 'verifier': touch('verifier'); wire(EDGE.gemini('verifier')); touch('gemini'); wire(EDGE.commander('verifier')); break;
      case 'agent_done':
        touch(node);
        agents[node] = { ...(agents[node] ?? { steps: 0 }), steps: e.steps, source: e.source, doneAt: now };
        break;
      case 'final': {
        running = false; touch('backend'); touch('console'); wire(EDGE.consoleBackend);
        const storedIn = typeof e.stored_in === 'string' ? e.stored_in.split('+') : [];
        if (storedIn.includes('firestore')) { touch('firestore'); wire(EDGE.backendFirestore); }
        if (storedIn.includes('bigquery')) { touch('bigquery'); wire(EDGE.backendBigquery); }
        lastRun = { seconds: e.seconds, agents: e.agents?.length ?? 0, model: e.model, dispatches: e.dispatches.length, storedIn, provider: e.provider };
        break;
      }
      default: break;
    }
    const text = describe(e);
    const feed = text ? [{ at: now, node, text }, ...s.feed].slice(0, FEED_MAX) : s.feed;
    return { nodeAt, edgeAt, agents, feed, running, runs, toolCalls, lastRun };
  }),
  refreshHealth: async () => {
    const base = getConfiguredApiBaseUrl();
    if (!base) { set({ health: { ...get().health, backend: 'down', checkedAt: Date.now() } }); return; }
    const getJson = async (path: string): Promise<Record<string, unknown> | null> => {
      try { const r = await fetch(apiUrl(path, base)); return r.ok ? ((await r.json()) as Record<string, unknown>) : null; } catch { return null; }
    };
    const [h, a, st, ver] = await Promise.all([getJson('/api/health'), getJson('/api/agents'), getJson('/api/storage'), getJson('/api/version')]);
    const flag = (v: unknown): Health => (v === true ? 'ok' : v === false ? 'down' : 'unknown');
    set({ health: {
      backend: h ? 'ok' : 'down',
      gemini: a ? flag(a.gemini) : 'unknown',
      firestore: st ? flag(st.firestore) : 'unknown',
      bigquery: st ? flag(st.bigquery) : 'unknown',
      model: typeof a?.model === 'string' ? a.model : undefined,
      host: typeof ver?.host === 'string' ? ver.host : undefined,
      checkedAt: Date.now(),
    } });
  },
}));

export const ACTIVE_MS = 2200;
export const isLive = (at: number | undefined, now: number): boolean => at !== undefined && now - at < ACTIVE_MS;
export { AGENT_NODES };
