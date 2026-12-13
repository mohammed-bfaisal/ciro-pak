import { useEffect, useState } from 'react';
import { EDGE, isLive, useSystemStore, type Health, type NodeId } from './systemStore';

interface NodeDef { id: NodeId; x: number; y: number; w: number; h: number; title: string; sub: string }
const NODES: NodeDef[] = [
  { id: 'console', x: 235, y: 30, w: 170, h: 36, title: 'Operator console', sub: 'React in the browser' },
  { id: 'backend', x: 235, y: 118, w: 180, h: 36, title: '/api/agent/respond', sub: 'FastAPI on Cloud Run' },
  { id: 'commander', x: 235, y: 195, w: 130, h: 40, title: 'Commander', sub: 'leads the team' },
  { id: 'intel', x: 40, y: 290, w: 68, h: 40, title: 'Intel', sub: '' },
  { id: 'fire_truck', x: 118, y: 290, w: 68, h: 40, title: 'Fire', sub: '' },
  { id: 'ambulance', x: 196, y: 290, w: 68, h: 40, title: 'Ambulance', sub: '' },
  { id: 'police_unit', x: 274, y: 290, w: 68, h: 40, title: 'Police', sub: '' },
  { id: 'other', x: 352, y: 290, w: 68, h: 40, title: 'Other', sub: '' },
  { id: 'verifier', x: 430, y: 290, w: 68, h: 40, title: 'Verifier', sub: '' },
  { id: 'cameras', x: 50, y: 455, w: 84, h: 40, title: 'Camera stills', sub: 'Gemini vision' },
  { id: 'gemini', x: 150, y: 455, w: 96, h: 40, title: 'Gemini', sub: 'AI Studio key' },
  { id: 'routes', x: 290, y: 455, w: 96, h: 40, title: 'Maps Routes', sub: 'traffic aware' },
  { id: 'firestore', x: 520, y: 100, w: 80, h: 36, title: 'Firestore', sub: 'run history' },
  { id: 'bigquery', x: 520, y: 160, w: 80, h: 36, title: 'BigQuery', sub: 'analytics' },
];
const AGENTS: NodeId[] = ['commander', 'intel', 'fire_truck', 'ambulance', 'police_unit', 'other', 'verifier'];
const AGENT_X: Record<string, number> = { intel: 40, fire_truck: 118, ambulance: 196, police_unit: 274, other: 352, verifier: 430 };
const ROUTE_USERS: NodeId[] = ['fire_truck', 'ambulance', 'police_unit', 'other'];

interface Wire { id: string; d: string; color: string }
const VIOLET = '#a78bfa'; const GREEN = '#34d399'; const BLUE = '#60a5fa'; const AMBER = '#fbbf24';
const WIRES: Wire[] = [
  { id: EDGE.consoleBackend, d: 'M235,48 V100', color: AMBER },
  { id: EDGE.backendCommander, d: 'M235,136 V175', color: AMBER },
  ...AGENTS.filter((n) => n !== 'commander').map((n) => ({ id: EDGE.commander(n), d: `M235,215 L${AGENT_X[n]},270`, color: AMBER })),
  { id: EDGE.gemini('commander'), d: 'M300,198 H455 V345', color: VIOLET },
  ...AGENTS.filter((n) => n !== 'commander').map((n) => ({ id: EDGE.gemini(n), d: `M${n === 'intel' ? 30 : AGENT_X[n] - 10},310 V345`, color: VIOLET })),
  ...ROUTE_USERS.map((n) => ({ id: EDGE.routes(n), d: `M${AGENT_X[n] + 10},310 V368`, color: GREEN })),
  { id: EDGE.intelCameras, d: 'M52,310 V435', color: BLUE },
  { id: EDGE.camerasGemini, d: 'M92,455 H102', color: BLUE },
  { id: EDGE.backendFirestore, d: 'M325,112 L480,100', color: AMBER },
  { id: EDGE.backendBigquery, d: 'M325,124 L480,160', color: AMBER },
];

const DOT: Record<Health, string> = { ok: '#34d399', down: '#f87171', unknown: '#525252' };

export function SystemPanel() {
  const s = useSystemStore();
  const host = s.health.host;
  const hostLabel = host === 'vercel' ? 'Vercel function, FastAPI' : host === 'cloud-run' ? 'Cloud Run service ciro-api, FastAPI' : 'Backend service, FastAPI';
  const backendSub = host === 'vercel' ? 'FastAPI on Vercel' : host === 'cloud-run' ? 'FastAPI on Cloud Run' : 'FastAPI';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    void useSystemStore.getState().refreshHealth();
    const t = setInterval(() => setNow(Date.now()), 300);
    const h = setInterval(() => void useSystemStore.getState().refreshHealth(), 10000);
    return () => { clearInterval(t); clearInterval(h); };
  }, []);

  const live = (id: string) => isLive(s.edgeAt[id], now);
  const gemLive = [...AGENTS.map((n) => EDGE.gemini(n)), EDGE.camerasGemini].some(live);
  const routeLive = ROUTE_USERS.some((n) => live(EDGE.routes(n)));
  const healthOf = (id: NodeId): Health | null => (id === 'backend' ? s.health.backend : id === 'gemini' ? s.health.gemini : id === 'firestore' ? s.health.firestore : id === 'bigquery' ? s.health.bigquery : null);
  const idle = s.runs === 0;

  return (
    <div className="space-y-4 p-3 text-xs text-neutral-300">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: DOT[s.health.backend] }} />Backend {s.health.backend === 'ok' ? 'online' : s.health.backend === 'down' ? 'not reachable' : 'checking'}</span>
        {s.health.model && <span className="text-neutral-500">Model {s.health.model}</span>}
        <span className={s.running ? 'font-semibold text-amber-300' : 'text-neutral-500'}>{s.running ? 'A run is in progress' : idle ? 'Idle' : 'Last run finished'}</span>
      </div>

      <svg viewBox="0 0 560 500" className="w-full" role="img" aria-label="Live diagram of the backend. Lines light up as the agent team works.">
        <style>{'@keyframes ciro-dash{to{stroke-dashoffset:-16}} .ciro-live{stroke-dasharray:5 4;animation:ciro-dash .6s linear infinite} @media (prefers-reduced-motion:reduce){.ciro-live{animation:none}}'}</style>
        <rect x="4" y="80" width="470" height="325" rx="10" fill="none" stroke="#2a2a2a" strokeDasharray="4 4" />
        <text x="14" y="96" fontSize="10" fill="#737373">{hostLabel}</text>
        <rect x="26" y="341" width="432" height="1.5" fill={gemLive ? VIOLET : '#2c2c2c'} opacity={gemLive ? 0.9 : 1} />
        <rect x="128" y="364" width="234" height="1.5" fill={routeLive ? GREEN : '#2c2c2c'} />
        <path d="M150,345 V435" stroke={gemLive ? VIOLET : '#2c2c2c'} strokeWidth="1.5" fill="none" className={gemLive ? 'ciro-live' : ''} />
        <path d="M290,368 V435" stroke={routeLive ? GREEN : '#2c2c2c'} strokeWidth="1.5" fill="none" className={routeLive ? 'ciro-live' : ''} />
        {WIRES.map((w) => (
          <path key={w.id} d={w.d} fill="none" strokeWidth={live(w.id) ? 2 : 1.5} stroke={live(w.id) ? w.color : '#2c2c2c'} className={live(w.id) ? 'ciro-live' : ''} />
        ))}
        {NODES.map((n) => {
          const on = isLive(s.nodeAt[n.id], now);
          const stat = s.agents[n.id];
          const done = stat?.doneAt !== undefined && !on;
          const stroke = on ? AMBER : done ? '#34d399' : '#3a3a3a';
          const sub = AGENTS.includes(n.id) && n.id !== 'commander'
            ? (stat ? (stat.doneAt ? `${stat.steps} steps` : 'working') : 'idle') : n.id === 'backend' ? backendSub : n.sub;
          const hl = healthOf(n.id);
          return (
            <g key={n.id}>
              <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx="6" fill={on ? '#2a1f08' : '#0e0e0e'} stroke={stroke} strokeWidth={on ? 2 : 1.2}
                style={on ? { filter: 'drop-shadow(0 0 6px rgba(251,191,36,.55))' } : undefined} />
              <text x={n.x} y={n.y - (sub ? 2 : -3)} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#e5e5e5">{n.title}</text>
              {sub && <text x={n.x} y={n.y + 11} textAnchor="middle" fontSize="8.5" fill="#8f8f8f">{sub}</text>}
              {hl && <circle cx={n.x + n.w / 2 - 7} cy={n.y - n.h / 2 + 7} r="3.5" fill={DOT[hl]}><title>{`${n.title} ${hl === 'ok' ? 'answers' : hl === 'down' ? 'is not available' : 'status unknown'}`}</title></circle>}
            </g>
          );
        })}
        <g fontSize="9" fill="#8f8f8f">
          <circle cx="16" cy="488" r="3" fill={VIOLET} /><text x="24" y="491">Gemini call</text>
          <circle cx="100" cy="488" r="3" fill={GREEN} /><text x="108" y="491">Maps route</text>
          <circle cx="186" cy="488" r="3" fill={BLUE} /><text x="194" y="491">Camera vision</text>
          <circle cx="282" cy="488" r="3" fill={AMBER} /><text x="290" y="491">Request, result, storage</text>
        </g>
      </svg>

      {idle && <p className="rounded-md border border-white/10 bg-[#111] p-2 text-neutral-400">Nothing has run yet. Start an incident from the Try it panel or the simulator in Agents mode and watch the lines light up. The dots show which services answer right now.</p>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['Runs this session', String(s.runs)], ['Tool calls', String(s.toolCalls)], ['Last run, agents', s.lastRun ? String(s.lastRun.agents) : 'none'], ['Last run, seconds', s.lastRun?.seconds != null ? String(s.lastRun.seconds) : 'none']].map(([k, v]) => (
          <div key={k} className="rounded-md border border-white/10 bg-[#111] p-2"><div className="text-[10px] uppercase tracking-wider text-neutral-500">{k}</div><div className="font-mono text-base text-neutral-100">{v}</div></div>
        ))}
      </div>
      {s.lastRun && <p className="text-neutral-500">Last run stored in {s.lastRun.storedIn.length ? s.lastRun.storedIn.join(' and ') : 'memory only'}.</p>}

      <div>
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Agents in the last run</h3>
        <table className="w-full text-left"><tbody>
          {AGENTS.filter((n) => s.agents[n]).length === 0 && <tr><td className="py-1 text-neutral-500">None yet.</td></tr>}
          {AGENTS.filter((n) => s.agents[n]).map((n) => {
            const a = s.agents[n]!;
            return (
              <tr key={n} className="border-t border-white/5">
                <td className="py-1 text-neutral-200">{NODES.find((x) => x.id === n)?.title}</td>
                <td className="py-1 text-neutral-400">{a.steps} steps</td>
                <td className="py-1 text-neutral-400">{a.startedAt && a.doneAt ? `${((a.doneAt - a.startedAt) / 1000).toFixed(1)} s` : 'working'}</td>
                <td className="py-1 text-neutral-400">{a.source === 'code' ? 'code fallback' : a.source ?? ''}</td>
              </tr>
            );
          })}
        </tbody></table>
      </div>

      <div>
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Live events</h3>
        <ul className="space-y-0.5" aria-live="polite">
          {s.feed.length === 0 && <li className="text-neutral-500">No events yet.</li>}
          {s.feed.map((f, i) => (
            <li key={`${f.at}-${i}`} className="flex gap-2"><span className="font-mono text-neutral-600">{new Date(f.at).toLocaleTimeString('en-GB')}</span><span>{f.text}</span></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
