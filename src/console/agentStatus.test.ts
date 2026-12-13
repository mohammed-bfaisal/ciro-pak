import { describe, expect, it } from 'vitest';
import { agentStatus } from './agentStatus';

describe('agentStatus', () => {
  it('is quiet unless agents mode is on', () => {
    expect(agentStatus('rules', { status: 'new' }, 0, undefined)).toBeNull();
  });
  it('says starting before the first plan line', () => {
    expect(agentStatus('agents', { status: 'new' }, 0, undefined)).toEqual({ who: 'Agents', text: 'starting' });
    expect(agentStatus('agents', { status: 'dispatched' }, 2, undefined)).toBeNull();
  });
  it('shows the latest agent and trims long text', () => {
    const s = agentStatus('agents', { status: 'new' }, 0, { trace: [{ kind: 'tool', agent: 'intel', text: 'x'.repeat(80) }] });
    expect(s?.who).toBe('Intel');
    expect(s?.text.endsWith('...')).toBe(true);
  });
  it('clears when the run is done', () => {
    expect(agentStatus('agents', { status: 'new' }, 0, { trace: [{ kind: 'done', text: 'finished' }] })).toBeNull();
  });
});
