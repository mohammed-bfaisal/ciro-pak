import { useEffect } from 'react';
import { latestDay, satLayer } from './satellite';
import { useWorldStore } from './worldStore';

/** Finds the newest day NASA has published for the chosen layer and moves the picked day back to it if it is later. */
export function useNewestDay(enabled: boolean): void {
  const layer = useWorldStore((s) => s.layer);
  const known = useWorldStore((s) => s.latest[layer]);
  useEffect(() => {
    if (!enabled || known !== undefined) return;
    const { setLatest, setDay } = useWorldStore.getState();
    void latestDay(satLayer(layer), (u) => fetch(u).then((r) => r.ok)).then((d) => {
      setLatest(layer, d);
      if (d && useWorldStore.getState().day > d) setDay(d);
    });
  }, [enabled, layer, known]);
}
