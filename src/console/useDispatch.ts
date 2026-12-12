import { useCallback, useEffect, useRef } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from './consoleStore';
import { buildDispatch, canDispatch, stepToward, URBAN_SPEED_MPS } from './dispatch';

let counter = 0;

/**
 * Returns dispatch(unitId, incidentId). Applies the events locally for instant feedback and moves the unit
 * in a straight line at 1 Hz until it arrives. In live mode the server stream overwrites this state (T-25).
 */
export function useDispatch(speed = 1) {
  const timers = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const setNotice = useConsoleStore((s) => s.setNotice);

  useEffect(() => {
    const t = timers.current;
    return () => { t.forEach((h) => clearInterval(h)); t.clear(); };
  }, []);

  return useCallback((unitId: string, incidentId: string) => {
    const st = useOpsStore.getState();
    const unit = st.units[unitId];
    const incident = st.incidents[incidentId];
    const check = canDispatch(unit, incident);
    if (!check.ok) { setNotice(check.reason ?? 'Cannot dispatch'); return false; }
    counter += 1;
    const nowIso = st.lastAt ?? new Date().toISOString();
    buildDispatch(unit, incident, nowIso, `a-op-${counter}`).forEach((b) => st.applyLocal(b as never));

    const target = incident!.location!;
    const prev = timers.current.get(unitId);
    if (prev) clearInterval(prev);
    const h = setInterval(() => {
      const cur = useOpsStore.getState().units[unitId];
      if (!cur?.position) return;
      const { position, arrived } = stepToward(cur.position, target, URBAN_SPEED_MPS * speed);
      useOpsStore.getState().applyLocal({ type: 'unit.updated', unit: { id: unitId, position, status: arrived ? 'on_scene' : 'en_route' } });
      if (arrived) { clearInterval(h); timers.current.delete(unitId); }
    }, 1000);
    timers.current.set(unitId, h);
    useConsoleStore.getState().selectUnit(null);
    setNotice(null);
    return true;
  }, [speed, setNotice]);
}
