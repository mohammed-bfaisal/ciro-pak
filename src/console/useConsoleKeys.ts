import { useEffect } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from './consoleStore';
import { sortQueue } from './incidents';
import { useDispatch } from './useDispatch';

/** Keyboard shortcuts (spec 11.6). 1 to 9 pick the nth card, D accepts the open dispatch suggestion, Escape clears. */
export function useConsoleKeys() {
  const dispatch = useDispatch();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const c = useConsoleStore.getState();
      if (e.key === 'Escape') { c.clearSelection(); c.setNotice(null); return; }
      if (/^[1-9]$/.test(e.key)) {
        const q = sortQueue(Object.values(useOpsStore.getState().incidents));
        const inc = q[Number(e.key) - 1];
        if (inc) c.selectIncident(inc.id);
        return;
      }
      if (e.key.toLowerCase() === 'd' && c.selectedIncidentId) {
        const st = useOpsStore.getState();
        const sug = Object.values(st.suggestions).find(
          (s) => s.kind === 'dispatch' && s.status === 'open' && (s.payload as { incident_id?: string }).incident_id === c.selectedIncidentId,
        );
        const unitId = (sug?.payload as { unit_id?: string } | undefined)?.unit_id;
        if (sug && unitId && dispatch(unitId, c.selectedIncidentId)) {
          st.applyLocal({ type: 'suggestion.resolved', suggestion: { ...sug, status: 'accepted' } });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch]);
}
