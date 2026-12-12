import { useMemo } from 'react';
import { MapCanvas } from '../console/map/MapCanvas';
import { useMap } from '../console/map/MapContext';
import { useIncidentLayer } from '../console/layers/useIncidentLayer';
import { useCameraLayer } from '../console/layers/useCameraLayer';
import { CAMERAS } from '../console/cameras';
import { useUnitLayer } from '../console/layers/useUnitLayer';
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import { useOpsFeed } from '../ops/useOpsFeed';
import { TopStrip } from '../console/TopStrip';
import { BriefCard } from '../console/BriefCard';
import { IncidentQueue } from '../console/IncidentQueue';
import { ContextPanel } from '../console/ContextPanel';
import { StateBanners } from '../console/StateBanners';
import { Drawer } from '../console/Drawer';
import { useConsoleStore } from '../console/consoleStore';
import { TracePage } from './TracePage';
import { SettingsPage } from './SettingsPage';
import { CallCard } from '../console/CallCard';
import { UnitTray } from '../console/UnitTray';
import { useConsoleKeys } from '../console/useConsoleKeys';
import { useConsoleSounds } from '../console/useConsoleSounds';

function Layers() {
  const map = useMap();
  const incidents = useOpsStore((s) => s.incidents);
  const list = useMemo(() => Object.values(incidents), [incidents]);
  useIncidentLayer(map, list);
  const city = useCityStore((s) => s.city);
  const cams = useMemo(() => CAMERAS.filter((c) => c.city === city), [city]);
  useCameraLayer(map, cams, list);
  const units = useOpsStore((s) => s.units);
  const assignments = useOpsStore((s) => s.assignments);
  useUnitLayer(map, units, assignments);
  return null;
}

/** The operator console. Everything on it is derived from opsStore (ADR-001). */
export function ConsolePage() {
  const city = useCityStore((s) => s.city);
  const { mode } = useOpsFeed('live');
  const drawer = useConsoleStore((s) => s.drawer);
  const openDrawer = useConsoleStore((s) => s.openDrawer);
  useConsoleKeys();
  useConsoleSounds();
  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#080808]">
      <MapCanvas city={city}>
        <Layers />
      </MapCanvas>
      <TopStrip feed={mode} />
      <StateBanners feed={mode} />
      <BriefCard className="absolute left-1/2 top-[120px] z-10 hidden w-[min(420px,50vw)] -translate-x-1/2 md:block md:top-14" />
      <CallCard />
      <ContextPanel className="absolute inset-x-0 bottom-[88px] z-20 max-h-[45dvh] rounded-t-xl border-t border-white/10 bg-[#080808]/95 backdrop-blur md:inset-x-auto md:right-0 md:top-12 md:max-h-none md:w-[380px] md:rounded-none md:border-l md:border-t-0" />
      <UnitTray className="absolute inset-x-0 bottom-0 z-10 h-[88px] border-t border-white/10 bg-[#080808]/90 backdrop-blur" />
      <IncidentQueue feed={mode} className="absolute inset-x-0 top-12 z-10 border-b border-white/10 bg-[#080808]/85 backdrop-blur md:bottom-[88px] md:right-auto md:w-80 md:border-b-0 md:border-r" />
      {drawer === 'trace' && <Drawer title="Agent trace" onClose={() => openDrawer(null)}><TracePage /></Drawer>}
      {drawer === 'settings' && <Drawer title="Settings" onClose={() => openDrawer(null)}><SettingsPage /></Drawer>}
    </div>
  );
}
