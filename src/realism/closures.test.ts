import { describe, expect, it } from 'vitest';
import { closureCircle, detourEta, routeCrosses, useClosureStore } from './closures';

const c = { lat: 24.86, lon: 67.0, r: 400 };

describe('closures', () => {
  it('detects a route through the circle even when no vertex is inside it', () => {
    expect(routeCrosses([[66.99, 24.86], [67.01, 24.86]], c)).toBe(true);
  });
  it('leaves a route that passes well clear', () => {
    expect(routeCrosses([[66.99, 24.88], [67.01, 24.88]], c)).toBe(false);
  });
  it('adds the detour time', () => {
    expect(detourEta(600)).toBe(1020);
  });
  it('draws a closed ring around the point', () => {
    const ring = closureCircle(24.86, 67, 400).coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(ring.length).toBe(49);
  });
  it('keeps one closure per incident', () => {
    useClosureStore.getState().reset();
    useClosureStore.getState().add({ id: 'c1', incidentId: 'i1', ...c });
    useClosureStore.getState().add({ id: 'c2', incidentId: 'i1', ...c });
    expect(useClosureStore.getState().closures).toHaveLength(1);
    useClosureStore.getState().remove('i1');
    expect(useClosureStore.getState().closures).toHaveLength(0);
  });
});
