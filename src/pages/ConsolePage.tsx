import { useEffect, useMemo } from 'react';
import { MapCanvas } from '../console/map/MapCanvas';
import { useMap } from '../console/map/MapContext';
import { useIncidentLayer } from '../console/layers/useIncidentLayer';
import { useCameraLayer } from '../console/layers/useCameraLayer';
import { useCameraMarkers } from '../console/layers/useCameraMarkers';
import { useHospitalMarkers } from '../console/layers/useHospitalMarkers';
import { activeCameraIds } from '../console/cameras';
import { HOSPITALS } from '../console/hospitals';
import { MapInfoCard, MapLayerChips } from '../console/MapInfoCard';
import { useMapPickStore } from '../console/mapPickStore';
import { CAMERAS } from '../console/cameras';
import { useUnitLayer } from '../console/layers/useUnitLayer';
import { useRouteLayer } from '../console/layers/useRouteLayer';
import { useSpeederMarker } from '../console/layers/useSpeederMarker';
import { useSatelliteLayer } from '../console/layers/useSatelliteLayer';
import { useWorldStore } from '../world/worldStore';
import { useNewestDay } from '../world/useNewestDay';
import { useRealism } from '../realism/useRealism';
import { useClosureLayer } from '../realism/useClosureLayer';
import { NoticeToast } from '../console/NoticeToast';
import { TimeBar } from '../time/TimeBar';
import { EventLogPanel } from '../time/EventLogPanel';
import { WorldPanel } from '../world/WorldPanel';
import { HazardBanner } from '../world/HazardBanner';
import { useSimStore } from '../console/simStore';
import { CctvPanel } from '../console/CctvPanel';
import { OptionsDrawer } from '../console/OptionsDrawer';
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import { useOpsFeed } from '../ops/useOpsFeed';
import { TopStrip } from '../console/TopStrip';
import { IncidentQueue } from '../console/IncidentQueue';
import { ContextPanel } from '../console/ContextPanel';
import { StateBanners } from '../console/StateBanners';
import { Drawer } from '../console/Drawer';
import { SystemPanel } from '../console/SystemPanel';
import { useConsoleStore } from '../console/consoleStore';
import { TracePage } from './TracePage';
import { SettingsPage } from './SettingsPage';
import { startAutoResponder } from '../console/autoResponse';
import { CallCard } from '../console/CallCard';
import { UnitTray } from '../console/UnitTray';
import { useConsoleKeys } from '../console/useConsoleKeys';
import { useConsoleSounds } from '../console/useConsoleSounds';

const NO_INCIDENTS: never[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const NO_RECORDS: any = {};

function Layers() {
  const map = useMap();
  const incidents = useOpsStore((s) => s.incidents);
  const list = useMemo(() => Object.values(incidents), [incidents]);
  const showIncidents = useMapPickStore((s) => s.showIncidents);
  const showUnits = useMapPickStore((s) => s.showUnits);
  const showRoutes = useMapPickStore((s) => s.showRoutes);
  const showClosures = useMapPickStore((s) => s.showClosures);
  useRealism();
  useClosureLayer(map, showClosures);
  useIncidentLayer(map, showIncidents ? list : NO_INCIDENTS);
  const city = useCityStore((s) => s.city);
  const cams = useMemo(() => CAMERAS.filter((c) => c.city === city), [city]);
  useCameraLayer(map, cams, list);
  const sat = useWorldStore();
  useNewestDay(sat.satOn);
  useSatelliteLayer(map, sat.satOn, sat.layer, sat.day);
  const showCameras = useMapPickStore((s) => s.showCameras);
  const showHospitals = useMapPickStore((s) => s.showHospitals);
  const activeCams = useMemo(() => activeCameraIds(cams, list), [cams, list]);
  useCameraMarkers(map, cams, activeCams, showCameras);
  const hospitals = useMemo(() => HOSPITALS.filter((h) => h.city === city), [city]);
  useHospitalMarkers(map, hospitals, showHospitals);
  const units = useOpsStore((s) => s.units);
  const assignments = useOpsStore((s) => s.assignments);
  useRouteLayer(map, showRoutes ? units : NO_RECORDS, showRoutes ? incidents : NO_RECORDS, showRoutes ? assignments : NO_RECORDS);
  useUnitLayer(map, showUnits ? units : NO_RECORDS, showUnits ? assignments : NO_RECORDS);
  useSpeederMarker(map);
  const focus = useSimStore((s) => s.focus);
  useEffect(() => {
    if (map && focus) map.flyTo({ center: [focus.lon, focus.lat], zoom: 15.2, duration: 1800, essential: true });
  }, [map, focus]);
  const fit = useSimStore((s) => s.fit);
  useEffect(() => {
    if (!map || !fit || fit.coords.length < 2) return;
    const lons = fit.coords.map((c) => c[0]);
    const lats = fit.coords.map((c) => c[1]);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 120, bottom: 200, left: 40, right: 40 }, maxZoom: 15, duration: 1500, essential: true });
  }, [map, fit]);
  return null;
}

/** The operator console. Everything on it is derived from opsStore (ADR-001). */
export function ConsolePage() {
  const city = useCityStore((s) => s.city);
  const { mode } = useOpsFeed('live');
  useEffect(() => startAutoResponder(), []);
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
      {/* Brief card hidden for now, it overlapped the call card.
      <BriefCard className="absolute left-1/2 top-[120px] z-10 hidden w-[min(420px,50vw)] -translate-x-1/2 md:block md:top-14" />
      */}
      <HazardBanner />
      <TimeBar />
      <NoticeToast />
      <CallCard />
      <CctvPanel />
      <MapLayerChips className="absolute bottom-[100px] left-[336px] z-20 hidden md:flex" />
      <MapInfoCard className="absolute bottom-[140px] left-[336px] z-40 hidden max-h-[calc(100%-13rem)] w-[300px] overflow-y-auto md:block" />
      <ContextPanel className="absolute inset-x-0 bottom-[88px] z-20 max-h-[45dvh] rounded-t-xl border-t border-white/10 bg-[#080808]/95 backdrop-blur md:inset-x-auto md:right-0 md:top-12 md:max-h-none md:w-[380px] md:rounded-none md:border-l md:border-t-0" />
      <UnitTray className="absolute inset-x-0 bottom-0 z-10 h-[88px] border-t border-white/10 bg-[#080808]/90 backdrop-blur" />
      <IncidentQueue feed={mode} className="absolute inset-x-0 top-12 z-10 border-b border-white/10 bg-[#080808]/85 backdrop-blur md:bottom-[88px] md:right-auto md:w-80 md:border-b-0 md:border-r" />
      {drawer === 'trace' && <Drawer title="Agent trace" onClose={() => openDrawer(null)}><TracePage /></Drawer>}
      {drawer === 'log' && <Drawer title="Event log" onClose={() => openDrawer(null)}><EventLogPanel /></Drawer>}
      {drawer === 'world' && <Drawer title="Hazards and satellite" onClose={() => openDrawer(null)}><WorldPanel /></Drawer>}
      {drawer === 'system' && <Drawer title="System view" onClose={() => openDrawer(null)}><SystemPanel /></Drawer>}
      {drawer === 'options' && <Drawer title="All options" onClose={() => openDrawer(null)}><OptionsDrawer /></Drawer>}
      {drawer === 'settings' && <Drawer title="Settings" onClose={() => openDrawer(null)}><SettingsPage /></Drawer>}
    </div>
  );
}
