import { useMemo } from 'react';
import { MapCanvas } from '../console/map/MapCanvas';
import { useMap } from '../console/map/MapContext';
import { useIncidentLayer } from '../console/layers/useIncidentLayer';
import { useUnitLayer } from '../console/layers/useUnitLayer';
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import { useOpsFeed } from '../ops/useOpsFeed';
import { TopStrip } from '../console/TopStrip';
import { IncidentQueue } from '../console/IncidentQueue';
import { ContextPanel } from '../console/ContextPanel';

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
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#080808]">
      <MapCanvas city={city}>
        <Layers />
      </MapCanvas>
      <TopStrip feed={mode} />
      <ContextPanel className="absolute bottom-24 right-0 top-12 z-10 hidden w-[380px] border-l border-white/10 bg-[#080808]/90 backdrop-blur md:flex" />
      <IncidentQueue className="absolute bottom-24 left-0 top-12 z-10 w-80 border-r border-white/10 bg-[#080808]/85 backdrop-blur" />
    </div>
  );
}
