import { describe, expect, it } from 'vitest';
import { erStatus, HOSPITALS } from '../console/hospitals';
import { chooseHospital, liveEr, useBedStore } from './hospitalBeds';

const khi = HOSPITALS.filter((h) => h.city === 'karachi');

describe('hospital beds', () => {
  it('starts from the stable simulated count and drops as beds are taken', () => {
    const h = khi[0];
    const base = erStatus(h);
    expect(liveEr(h, {}).open).toBe(base.open);
    expect(liveEr(h, { [h.id]: 1 }).open).toBe(Math.max(0, base.open - 1));
    expect(liveEr(h, { [h.id]: 999 }).level).toBe('full');
  });
  it('sends to the nearest hospital and diverts when it is full', () => {
    const near = khi[0];
    const full = { [near.id]: 999 };
    const open = chooseHospital(khi, near.lat, near.lon, {});
    if (liveEr(near, {}).open > 0) expect(open?.chosen.id).toBe(near.id);
    const diverted = chooseHospital(khi, near.lat, near.lon, full);
    expect(diverted?.chosen.id).not.toBe(near.id);
    expect(diverted?.skipped?.id).toBe(near.id);
  });
  it('falls back to the nearest when every hospital is full', () => {
    const all = Object.fromEntries(khi.map((h) => [h.id, 999]));
    const r = chooseHospital(khi, khi[0].lat, khi[0].lon, all);
    expect(r?.chosen.id).toBe(khi[0].id);
    expect(r?.skipped).toBeNull();
  });
  it('holds a bed then frees it', async () => {
    useBedStore.getState().reset();
    useBedStore.getState().admit('h1', { assignmentId: 'a', unitId: 'u', to: 'h1', at: 0 }, 10);
    expect(useBedStore.getState().taken.h1).toBe(1);
    await new Promise((r) => setTimeout(r, 30));
    expect(useBedStore.getState().taken.h1).toBe(0);
  });
});
