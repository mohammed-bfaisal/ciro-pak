// Surge mode. A burst of scripted calls to show the console under load. Uses the fast rules dispatch so free tier limits do not stall it.
import { useConsoleStore } from '../console/consoleStore';
import { triggerScenario } from '../console/sim';
import { useSimStore } from '../console/simStore';

export const SURGE_PLAN = ['accident', 'medical', 'fire', 'flood', 'medical', 'crowd', 'accident', 'flood', 'medical', 'fire'];
export const SURGE_GAP_MS = 1200;
let timers: ReturnType<typeof setTimeout>[] = [];

export function startSurge(): void {
  stopSurge();
  useSimStore.getState().set({ autoMode: 'rules' });
  useConsoleStore.getState().setNotice(`Surge mode. ${SURGE_PLAN.length} calls coming in, simulated, with rules based dispatch.`);
  SURGE_PLAN.forEach((id, i) => timers.push(setTimeout(() => triggerScenario(id), i * SURGE_GAP_MS)));
}

export function stopSurge(): void {
  timers.forEach(clearTimeout);
  timers = [];
}
