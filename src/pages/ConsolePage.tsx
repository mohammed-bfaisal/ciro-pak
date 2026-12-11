import { useMemo } from 'react';
import { MapCanvas } from '../console/map/MapCanvas';
import { useMap } from '../console/map/MapContext';
import { useIncidentLayer } from '../console/layers/useIncidentLayer';
import { useUnitLayer } from '../console/layers/useUnitLayer';
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import { useOpsFeed } from '../ops/useOpsFeed';
import { OfflineDemoBadge } from '../ops/OfflineDemoBadge';

function Layers() {
  const map = useMap();
  const incidents = useOpsStore((s) => s.incidents);
  const list = useMemo(() => Object.values(incidents), [incidents]);
  useIncidentLayer(map, list);
  const units = useOpsStore((s) => s.units);
  const assignments = useOpsStore((s) => s.assignments);
  useUnitLayer(map, units, assignments);
  return null;
}

/** The operator console. Everything on it is derived from opsStore (ADR-001). */
export function ConsolePage() {
  const city = useCityStore((s) => s.city);
  const { mode } = useOpsFeed('live');
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#080808]">
      <MapCanvas city={city}>
        <Layers />
      </MapCanvas>
      {mode === 'offline-demo' && <OfflineDemoBadge className="absolute left-3 top-3 z-10" />}
    </div>
  );
}
