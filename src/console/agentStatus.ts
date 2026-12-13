// What the dispatch agents are doing for an incident, shown on its queue card so a long run never looks frozen.
import { agentName } from './autoResponse';

interface Line { kind: string; text: string; agent?: string }

export interface AgentStatus { who: string; text: string }

const END = new Set(['done', 'fallback']);

export function agentStatus(
  mode: 'off' | 'rules' | 'agents',
  incident: { status: string },
  assignedCount: number,
  plan: { trace?: Line[] } | undefined,
): AgentStatus | null {
  if (mode !== 'agents') return null;
  const trace = plan?.trace ?? [];
  const last = trace[trace.length - 1];
  if (last && END.has(last.kind)) return null;
  if (!plan) return incident.status === 'new' && assignedCount === 0 ? { who: 'Agents', text: 'starting' } : null;
  if (!last) return { who: 'Commander', text: 'reading the call' };
  return { who: agentName(last.agent), text: last.text.length > 52 ? `${last.text.slice(0, 50)}...` : last.text };
}
