// Gemini agents behind the orchestrator. Every call can fail, callers must keep their rules fallback.
import { apiFetch } from './client';

export type AgentRole = 'triage' | 'dispatcher' | 'verifier';
export interface AgentReply {
  provider: 'gemini' | 'fallback';
  model?: string;
  role: AgentRole;
  fallbackReason?: string;
  extra?: string[];
  reason?: string;
  picks?: { type: string; unit_id: string; reason: string }[];
  approve?: boolean;
  concerns?: string[];
}

/** Resolves null on any error or after the timeout, so dispatch never waits on the model for long. */
export async function askAgent(role: AgentRole, context: Record<string, unknown>, timeoutMs = 9000): Promise<AgentReply | null> {
  try {
    const call = apiFetch<AgentReply>(`/api/agents/${role}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(context) });
    const reply = await Promise.race([call, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
    return reply && reply.provider === 'gemini' ? reply : null;
  } catch { return null; }
}
