import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { getOrchestratorBaseUrl } from '../api/orchestrator';
import { createPollFeed } from './pollFeed';
import { useOpsStore } from './opsStore';
import { seedFleet } from './seedFleet';
import { useCityStore } from '../store/cityStore';
import { createShiftPlayer, OFFLINE_SHIFT } from './shiftPlayer';
import type { OpsEvent } from './types';

export type FeedMode = 'connecting' | 'live' | 'offline-demo';

export function opsWsUrl(base: string, shift: string, since: number): string {
  const ws = base.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
  return `${ws}/ws/ops?shift=${encodeURIComponent(shift)}&since=${since}`;
}

// Set VITE_LIVE_FEED=poll on hosts without WebSocket support (the Vercel build). The same events arrive over
// plain requests. Nothing changes when it is unset.
export const LIVE_FEED_POLL = (import.meta.env.VITE_LIVE_FEED as string | undefined)?.trim().toLowerCase() === 'poll';

const CONNECT_TIMEOUT_MS = 2500;
const RETRY_MS = 4000;

/**
 * Feeds opsStore. Tries the orchestrator first. If it cannot be reached within a short time the
 * bundled OFFLINE DEMO shift plays instead (FR-MODE-005, AT-08) and the feed keeps retrying in the
 * background. When the orchestrator returns the demo stops and the live stream takes over.
 */
export function useOpsFeed(shift = 'live'): { mode: FeedMode; speed: number; setSpeed: (n: number) => void } {
  const [mode, setMode] = useState<FeedMode>('connecting');
  const [speed, setSpeedState] = useState(1);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    let player: ReturnType<typeof createShiftPlayer> | null = null;
    let poller: ReturnType<typeof createPollFeed> | null = null;
    let pollOpen = false;
    const store = useOpsStore.getState();

    const stopDemo = () => { player?.stop(); player = null; };
    const startDemo = () => {
      if (player || disposed) return;
      store.reset();
      player = createShiftPlayer(OFFLINE_SHIFT, (e) => useOpsStore.getState().apply(e), { speed });
      player.start();
      setMode('offline-demo');
    };

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(opsWsUrl(getOrchestratorBaseUrl(), shift, useOpsStore.getState().lastSeq));
      } catch {
        startDemo();
        retry = setTimeout(connect, RETRY_MS);
        return;
      }
      giveUp = setTimeout(startDemo, CONNECT_TIMEOUT_MS);
      ws.onopen = () => {
        clearTimeout(giveUp);
        if (player) { stopDemo(); useOpsStore.getState().reset(); }
        seedFleet(useCityStore.getState().city);
        setMode('live');
      };
      ws.onmessage = (m) => {
        try { useOpsStore.getState().apply(JSON.parse(m.data as string) as OpsEvent); } catch { /* ignore a bad frame */ }
      };
      ws.onclose = () => {
        clearTimeout(giveUp);
        if (disposed) return;
        startDemo();
        retry = setTimeout(connect, RETRY_MS);
      };
      ws.onerror = () => ws?.close();
    };

    if (LIVE_FEED_POLL) {
      giveUp = setTimeout(startDemo, CONNECT_TIMEOUT_MS);
      poller = createPollFeed({
        fetchEvents: async (since) =>
          (await apiFetch<{ events: OpsEvent[] }>(`/api/shifts/${encodeURIComponent(shift)}/events?since=${since}`)).events,
        getSince: () => useOpsStore.getState().lastSeq,
        onOpen: () => {
          clearTimeout(giveUp);
          if (player) { stopDemo(); useOpsStore.getState().reset(); }
          seedFleet(useCityStore.getState().city);
          pollOpen = true;
          setMode('live');
        },
        onEvents: (es) => es.forEach((e) => useOpsStore.getState().apply(e)),
        onFail: () => { pollOpen = false; startDemo(); },
      });
      poller.start();
    } else connect();
    // A city picked during a live shift brings its own stations onto the map.
    const unCity = useCityStore.subscribe((c) => { if (ws?.readyState === WebSocket.OPEN || pollOpen) seedFleet(c.city); });
    return () => {
      disposed = true;
      unCity();
      clearTimeout(retry);
      clearTimeout(giveUp);
      stopDemo();
      poller?.stop();
      if (ws) { ws.onclose = null; ws.close(); }
    };
    // `speed` is applied through setSpeed below, so the feed is not rebuilt when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shift]);

  const setSpeed = (n: number) => setSpeedState(n);
  return { mode, speed, setSpeed };
}
