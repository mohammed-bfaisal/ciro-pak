import { useEffect } from 'react';
import { useOpsStore } from '../ops/opsStore';
import { hasSoundPref, loadSoundPref, play } from '../sound/bank';
import { useConsoleStore } from './consoleStore';
import { deadlineMs, isUrgent } from './incidents';

/** Plays the sound bank from store changes (spec 11.8). Reads the mute flag at play time. */
export function useConsoleSounds() {
  useEffect(() => {
    const muted = () => !useConsoleStore.getState().soundOn;
    const unsub = useOpsStore.subscribe((s, prev) => {
      if (s.lastSeq === prev.lastSeq && s.assignments === prev.assignments && s.units === prev.units) return;
      if (Object.keys(s.incidents).some((id) => !prev.incidents[id])) play('newIncident', { muted: muted() });
      if (Object.keys(s.calls).some((id) => !prev.calls[id])) play('callConnected', { muted: muted() });
      if (Object.keys(s.assignments).some((id) => !prev.assignments[id])) play('dispatch', { muted: muted() });
      if (Object.values(s.units).some((u) => u.status === 'on_scene' && prev.units[u.id]?.status !== 'on_scene')) play('arrived', { muted: muted() });
      if (Object.values(s.verdicts).some((v) => !v.pending && prev.verdicts[v.id]?.pending !== false)) play('shutter', { muted: muted() });
    });
    // Deadline sounds. Event time re-anchors on every event and then follows the wall clock.
    let anchorWall = Date.now();
    let anchorAt = useOpsStore.getState().lastAt;
    const unsubAnchor = useOpsStore.subscribe((st) => {
      if (st.lastAt !== anchorAt) { anchorAt = st.lastAt; anchorWall = Date.now(); }
    });
    const alarmed = new Set<string>();
    let ticks = 0;
    const timer = setInterval(() => {
      if (!anchorAt) return;
      const now = Date.parse(anchorAt) + (Date.now() - anchorWall);
      const open = Object.values(useOpsStore.getState().incidents).filter((i) => i.status === 'new' || i.status === 'triaged');
      for (const i of open) {
        if (now > deadlineMs(i) && !alarmed.has(i.id)) { alarmed.add(i.id); play('alarm', { muted: muted() }); }
      }
      ticks += 1;
      if (ticks % 10 === 0 && open.some((i) => isUrgent(i, now))) play('tick', { muted: muted() });
    }, 1000);
    // FR-SND-002. With no saved choice, sound is on in Training and off in Live.
    const modeUnsub = useOpsStore.subscribe((st, prev) => {
      if (st.shift?.mode !== prev.shift?.mode && !hasSoundPref()) useConsoleStore.setState({ soundOn: loadSoundPref(st.shift?.mode) });
    });
    return () => { unsub(); unsubAnchor(); modeUnsub(); clearInterval(timer); };
  }, []);
}
