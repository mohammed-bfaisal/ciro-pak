import { beforeEach, describe, expect, it } from 'vitest';
import type { CommanderEvent } from '../api/commander';
import { EDGE, isLive, nodeOfAgent, useSystemStore } from './systemStore';

const ev = (e: unknown) => e as CommanderEvent;
const feed = (events: CommanderEvent[], t0 = 1000) => events.forEach((e, i) => useSystemStore.getState().noteEvent(e, t0 + i * 100));

describe('systemStore', () => {
  beforeEach(() => useSystemStore.getState().reset());

  it('maps agent ids to graph nodes', () => {
    expect(nodeOfAgent(undefined)).toBe('commander');
    expect(nodeOfAgent('intel')).toBe('intel');
    expect(nodeOfAgent('specialist:fire_truck')).toBe('fire_truck');
    expect(nodeOfAgent('specialist:rescue_team')).toBe('other');
    expect(nodeOfAgent('verifier')).toBe('verifier');
  });

  it('a run lights the real path, console to backend to commander to Gemini', () => {
    feed([ev({ type: 'start', agent: 'commander', model: 'gemini-x' })]);
    const s = useSystemStore.getState();
    expect(s.running).toBe(true);
    expect(s.runs).toBe(1);
    expect(isLive(s.edgeAt[EDGE.consoleBackend], 1100)).toBe(true);
    expect(isLive(s.edgeAt[EDGE.backendCommander], 1100)).toBe(true);
    expect(isLive(s.nodeAt.gemini, 1100)).toBe(true);
    expect(isLive(s.nodeAt.gemini, 5000)).toBe(false);
  });

  it('spawns, route calls and camera checks light their own wires and count steps', () => {
    feed([
      ev({ type: 'start', agent: 'commander' }),
      ev({ type: 'spawn', agent: 'specialist:ambulance', task: 'best ambulance' }),
      ev({ type: 'tool_call', agent: 'specialist:ambulance', step: 1, name: 'get_road_route', args: {}, why: '' }),
      ev({ type: 'spawn', agent: 'intel', task: 'risks' }),
      ev({ type: 'tool_call', agent: 'intel', step: 1, name: 'check_cameras', args: {}, why: '' }),
    ]);
    const s = useSystemStore.getState();
    expect(s.edgeAt[EDGE.commander('ambulance')]).toBeDefined();
    expect(s.edgeAt[EDGE.routes('ambulance')]).toBeDefined();
    expect(s.edgeAt[EDGE.intelCameras]).toBeDefined();
    expect(s.nodeAt.cameras).toBeDefined();
    expect(s.agents.ambulance?.steps).toBe(1);
    expect(s.toolCalls).toBe(2);
  });

  it('a final event records the run and lights only the stores that were written', () => {
    feed([
      ev({ type: 'start', agent: 'commander' }),
      ev({ type: 'agent_done', agent: 'intel', steps: 3, source: 'gemini', result: {} }),
      ev({ type: 'final', provider: 'gemini', model: 'gemini-x', dispatches: [{}, {}], flags: [], seconds: 5.3, agents: ['commander', 'intel'], stored_in: 'firestore+bigquery' }),
    ]);
    const s = useSystemStore.getState();
    expect(s.running).toBe(false);
    expect(s.lastRun).toMatchObject({ seconds: 5.3, agents: 2, dispatches: 2, storedIn: ['firestore', 'bigquery'] });
    expect(s.agents.intel).toMatchObject({ steps: 3, source: 'gemini' });
    expect(s.edgeAt[EDGE.backendFirestore]).toBeDefined();
    useSystemStore.getState().reset();
    feed([ev({ type: 'final', provider: 'gemini', dispatches: [], flags: [], stored_in: 'memory' })]);
    expect(useSystemStore.getState().edgeAt[EDGE.backendFirestore]).toBeUndefined();
  });

  it('keeps a short feed, newest first', () => {
    feed(Array.from({ length: 30 }, (_, i) => ev({ type: 'dispatch', agent: 'commander', callsign: `U${i}`, unit_id: 'u', unit_type: 'x', why: '', straight_km: 1, road_km: 1, eta_min: 1 })));
    const f = useSystemStore.getState().feed;
    expect(f.length).toBe(14);
    expect(f[0].text).toBe('Dispatched U29');
  });
});
