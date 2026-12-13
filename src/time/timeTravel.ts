import { create } from 'zustand';
import { useOpsStore } from '../ops/opsStore';
import { getEntries, replayTo, setViewing } from './journal';

/** viewT is the wall time being viewed, or null when the console is live. */
export const useTimeStore = create<{ viewT: number | null }>(() => ({ viewT: null }));

export function goPast(t: number): void {
  setViewing(true);
  useTimeStore.setState({ viewT: t });
  useOpsStore.setState(replayTo(getEntries(), t));
}

export function goLive(): void {
  setViewing(false);
  useTimeStore.setState({ viewT: null });
  useOpsStore.setState(replayTo(getEntries(), Number.POSITIVE_INFINITY));
}
