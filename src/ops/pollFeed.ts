import type { OpsEvent } from './types';

export interface PollFeedDeps {
  /** Returns the events after `since`. Throws when the orchestrator cannot be reached. */
  fetchEvents: (since: number) => Promise<OpsEvent[]>;
  getSince: () => number;
  onOpen: () => void;
  onEvents: (events: OpsEvent[]) => void;
  onFail: () => void;
  intervalMs?: number;
}

/**
 * The same feed as the WebSocket, over plain requests, for hosts that cannot hold a socket (Vercel).
 * The first answer counts as "connected", exactly like a socket opening. A failure after that is reported
 * once, and the next answer reconnects.
 */
export function createPollFeed(deps: PollFeedDeps): { start: () => void; stop: () => void } {
  const every = deps.intervalMs ?? 2000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = true;
  let open = false;
  let failedReported = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const events = await deps.fetchEvents(deps.getSince());
      if (stopped) return;
      if (!open) { open = true; failedReported = false; deps.onOpen(); }
      if (events.length) deps.onEvents(events);
    } catch {
      if (stopped) return;
      open = false;
      if (!failedReported) { failedReported = true; deps.onFail(); }
    }
    if (!stopped) timer = setTimeout(tick, every);
  };

  return {
    start() { if (!stopped) return; stopped = false; void tick(); },
    stop() { stopped = true; if (timer) clearTimeout(timer); },
  };
}
