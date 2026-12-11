import { useState, type ComponentType } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  BrainCircuit,
  GitCompareArrows,
  Loader2,
  Play,
  RotateCcw,
  Truck,
  User,
} from 'lucide-react';
import { runAIDispatch } from '../../legacy/agents/orchestrator';
import { getIncidentComplexity, CRISIS_RESOURCE_NEEDS } from '../../legacy/agents/resourceAllocator';
import { getCrisisSeverityScore } from '../../legacy/agents/crisisDetector';
import { colors, getSeverityColor, getStatusColor } from '../../constants/colors';
import { useCityStore } from '../../store/cityStore';
import { useCrisisStore } from '../../store/crisisStore';
import { useResourceStore } from '../../store/resourceStore';
import { useSessionStore } from '../../store/sessionStore';
import { resetDashboardRun } from '../../utils/dashboardRunState';
import { formatRouteEta, getOccupancyPercent } from '../../utils/formatting';
import type { IncidentRuntime } from '../../types';

type RailTab = 'units' | 'incidents' | 'trace' | 'impact';
type IncidentFilter = 'all' | 'resolved' | 'missed';

interface DesktopOperationsRailProps {
  onSelectCrisis: (id: string) => void;
}

const tabs: { id: RailTab; label: string; icon: ComponentType<{ size?: number }> }[] = [
  { id: 'units', label: 'Units', icon: Truck },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
  { id: 'trace', label: 'Trace', icon: BrainCircuit },
  { id: 'impact', label: 'Impact', icon: GitCompareArrows },
];

export function DesktopOperationsRail({ onSelectCrisis }: DesktopOperationsRailProps) {
  const [activeTab, setActiveTab] = useState<RailTab>('units');
  const [incidentFilter, setIncidentFilter] = useState<IncidentFilter>('all');
  const [isAIDispatching, setIsAIDispatching] = useState(false);
  const city = useCityStore((state) => state.city);
  const live = useSessionStore((state) => state.live);
  const traceEvents = useSessionStore((state) => state.traceEvents);
  const impactSnapshots = useSessionStore((state) => state.impactSnapshots);
  const crises = useCrisisStore((state) => state.crises);
  const resources = useResourceStore((state) => state.resources);
  const selectedUnitId = useResourceStore((state) => state.selectedUnitId);
  const dispatchMode = useResourceStore((state) => state.dispatchMode);
  const simulationRunning = useResourceStore((state) => state.simulationRunning);
  const simulationSpeed = useResourceStore((state) => state.simulationSpeed);

  const busyUnits = resources.filter((resource) => resource.status !== 'available').length;
  const score = live?.score;

  const startOrToggle = () => {
    if (!live || live.session.city !== city) {
      useSessionStore.getState().start(city);
      useResourceStore.setState({ simulationRunning: true, isPaused: false });
      return;
    }
    useResourceStore.getState().toggleSimulation();
  };

  const runAI = async () => {
    if (isAIDispatching) return;
    if (!live || live.session.city !== city) {
      useSessionStore.getState().start(city);
      useResourceStore.setState({ simulationRunning: true, isPaused: false });
    }
    if (useCrisisStore.getState().crises.length === 0) {
      useSessionStore.getState().tick(6);
    }
    useResourceStore.getState().setDispatchMode('off');
    setIsAIDispatching(true);
    await runAIDispatch(city);
    setIsAIDispatching(false);
  };

  return (
    <aside
      className="hidden desktop:flex absolute right-3 top-3 bottom-3 z-20 w-[360px] flex-col overflow-hidden rounded-xl border"
      style={{
        background: 'rgba(12,12,12,0.95)',
        borderColor: colors.borderStrong,
        boxShadow: '0 18px 60px rgba(0,0,0,0.42)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
      }}
    >
      <header className="border-b px-4 py-3" style={{ borderColor: colors.borderDefault }}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: colors.amber }}>
              <Activity size={15} />
              Operations
            </div>
            <div className="mt-1 text-[11px]" style={{ color: colors.textSecondary }}>
              {live ? `${formatClock(live.elapsedMinutes)} shift time` : 'Idle shift clock'}
            </div>
          </div>
          <div className="rounded-lg px-2 py-1 text-xs font-semibold" style={{ background: colors.raised, color: colors.textPrimary }}>
            {simulationSpeed}x
          </div>
        </div>
      </header>

      <section className="border-b px-3 py-3" style={{ borderColor: colors.borderSubtle }}>
        <div className="grid grid-cols-3 gap-2">
          <CommandButton
            active={simulationRunning}
            icon={simulationRunning ? Activity : Play}
            label={simulationRunning ? 'Running' : 'Simulate'}
            onClick={startOrToggle}
          />
          <CommandButton
            active={dispatchMode === 'manual'}
            icon={User}
            label="Manual"
            onClick={() => useResourceStore.getState().setDispatchMode(dispatchMode === 'manual' ? 'off' : 'manual')}
          />
          <CommandButton
            active={isAIDispatching}
            icon={isAIDispatching ? Loader2 : Bot}
            label={isAIDispatching ? 'Routing' : 'AI Dispatch'}
            onClick={runAI}
            disabled={isAIDispatching}
            spin={isAIDispatching}
          />
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => resetDashboardRun(city)}
            className="flex h-10 w-11 items-center justify-center rounded-lg"
            style={{
              background: colors.raised,
              color: colors.textSecondary,
            }}
            aria-label="Reset current run"
            title="Reset current run"
          >
            <RotateCcw size={15} />
          </button>
          <div className="grid flex-1 grid-cols-5 gap-1 rounded-lg p-1" style={{ background: colors.raised }}>
            {([1, 2, 5, 10, 20] as const).map((speed) => (
              <button
                key={speed}
                type="button"
                onClick={() => useResourceStore.getState().setSimulationSpeed(speed)}
                className="h-8 rounded-md text-xs font-semibold"
                style={{
                  background: simulationSpeed === speed ? colors.amberMuted : 'transparent',
                  color: simulationSpeed === speed ? colors.amber : colors.textDim,
                }}
              >
                {speed}x
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-4 gap-2 border-b px-3 py-3" style={{ borderColor: colors.borderSubtle }}>
        <RailStat
          label="Handled"
          value={score?.handledIncidents ?? 0}
          color={colors.success}
          onClick={() => { setActiveTab('incidents'); setIncidentFilter('resolved'); }}
        />
        <RailStat
          label="Missed"
          value={score?.missedIncidents ?? 0}
          color={colors.danger}
          onClick={() => { setActiveTab('incidents'); setIncidentFilter('missed'); }}
        />
        <RailStat label="Trust" value={`${score?.publicTrust ?? 72}%`} color={colors.amber} />
        <RailStat label="Units" value={`${busyUnits}/${resources.length}`} color={colors.info} />
      </section>

      <nav className="grid grid-cols-4 gap-1 border-b px-2 py-2" style={{ borderColor: colors.borderSubtle }}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="flex h-9 min-w-0 items-center justify-center gap-1 rounded-lg text-[11px] font-semibold"
              style={{
                background: active ? colors.amberMuted : 'transparent',
                color: active ? colors.amber : colors.textDim,
              }}
            >
              <Icon size={13} />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 hide-scrollbar">
        {activeTab === 'units' && (
          <div className="space-y-2">
            {dispatchMode === 'manual' && (
              <div className="rounded-lg px-3 py-2 text-[11px]" style={{ background: colors.raised, color: colors.textDim }}>
                Manual dispatch: pick an <span style={{ color: colors.success }}>available</span> unit, then click an incident.
              </div>
            )}
            {resources.map((resource) => {
              const selected = resource.id === selectedUnitId;
              const isAvailable = resource.status === 'available';
              const selectable = dispatchMode !== 'manual' || isAvailable;
              const occupancy = getOccupancyPercent(resource);
              const remainingEta = (resource.etaSeconds ?? ((resource.etaMinutes ?? 0) * 60)) * (1 - resource.movementProgress);
              const routeLabel = resource.routeProvider === 'google'
                ? 'Google traffic'
                : resource.routeProvider === 'osrm'
                  ? 'OSRM fallback'
                  : 'No route data';
              const routeUpdated = resource.routeRefreshedAt ?? resource.trafficUpdatedAt;
              return (
                <button
                  key={resource.id}
                  type="button"
                  disabled={!selectable}
                  onClick={() => selectable && useResourceStore.getState().selectUnit(selected ? null : resource.id)}
                  className="w-full rounded-lg border px-3 py-2 text-left"
                  style={{
                    background: selected ? colors.amberMuted : colors.raised,
                    borderColor: selected ? colors.borderAmber : colors.borderSubtle,
                    opacity: selectable ? 1 : 0.5,
                    cursor: selectable ? 'pointer' : 'not-allowed',
                  }}
                  title={!selectable ? 'Only available units can be manually dispatched' : undefined}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold" style={{ color: colors.textPrimary }}>
                        {resource.label}
                      </span>
                      <span className="mt-1 block text-[11px]" style={{ color: getStatusColor(resource.status) }}>
                        {resource.status}
                        {resource.status === 'en_route' ? ` - ${formatRouteEta(remainingEta)}` : ''}
                      </span>
                    </span>
                    <span className="text-[10px] uppercase tracking-wide" style={{ color: colors.textDim }}>
                      {resource.type.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full overflow-hidden" style={{ background: colors.overlay }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${occupancy}%`,
                          background: isAvailable ? colors.success : colors.amber,
                        }}
                      />
                    </div>
                    <span className="text-[10px] flex-shrink-0" style={{ color: colors.textDim }}>
                      {occupancy}% busy
                    </span>
                  </div>
                  <div className="mt-2 text-[11px]" style={{ color: resource.routeProvider === 'google' ? colors.success : colors.textDim }}>
                    {routeLabel}
                    {routeUpdated ? ` - refreshed ${formatShortTime(routeUpdated)}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'incidents' && (
          <div className="space-y-2">
            {incidentFilter !== 'all' && (
              <div className="flex items-center justify-between gap-2 rounded-lg px-3 py-2" style={{ background: colors.raised }}>
                <span className="text-[11px] font-semibold" style={{ color: incidentFilter === 'resolved' ? colors.success : colors.danger }}>
                  Showing {incidentFilter === 'resolved' ? 'handled' : 'missed'} incidents
                </span>
                <button type="button" onClick={() => setIncidentFilter('all')} className="text-[11px] font-semibold" style={{ color: colors.amber }}>
                  Show all
                </button>
              </div>
            )}

            {incidentFilter === 'all' && crises.some((c) => c.status === 'resolved' || c.status === 'false_alarm') && (
              <button
                type="button"
                onClick={() => useCrisisStore.setState((state) => ({
                  crises: state.crises.filter((c) => c.status !== 'resolved' && c.status !== 'false_alarm'),
                }))}
                className="w-full rounded-lg px-3 py-2 text-[11px] font-semibold"
                style={{ background: colors.raised, color: colors.textSecondary }}
              >
                Clear completed incidents
              </button>
            )}

            {incidentFilter === 'all' && crises.length === 0 && <EmptyState label="No active incidents yet" />}

            {incidentFilter === 'all' && crises.map((crisis) => {
              const assignedCount = resources.filter((resource) => resource.assignedCrisisId === crisis.id).length;
              const runtime = live?.incidents.find((incident) => incident.crisisId === crisis.id);
              return (
                <IncidentRow
                  key={crisis.id}
                  title={crisis.title}
                  severity={crisis.severity}
                  severityScore={getCrisisSeverityScore(crisis)}
                  complexity={getIncidentComplexity(crisis.type)}
                  timeLabel={formatIncidentTime(runtime, live?.elapsedMinutes ?? 0)}
                  assignedCount={assignedCount}
                  agencies={CRISIS_RESOURCE_NEEDS[crisis.type] ?? CRISIS_RESOURCE_NEEDS.unknown}
                  onClick={() => onSelectCrisis(crisis.id)}
                  onDelete={crisis.status === 'resolved' || crisis.status === 'false_alarm'
                    ? () => useCrisisStore.setState((state) => ({ crises: state.crises.filter((c) => c.id !== crisis.id) }))
                    : undefined}
                />
              );
            })}

            {incidentFilter !== 'all' && (live?.incidents ?? [])
              .filter((incident) => incident.status === incidentFilter)
              .map((incident) => {
                const crisis = crises.find((candidate) => candidate.id === incident.crisisId);
                if (!crisis) return null;
                const assignedCount = resources.filter((resource) => resource.assignedCrisisId === crisis.id).length;
                return (
                  <IncidentRow
                    key={crisis.id}
                    title={crisis.title}
                    severity={crisis.severity}
                    severityScore={getCrisisSeverityScore(crisis)}
                    complexity={getIncidentComplexity(crisis.type)}
                    timeLabel={formatIncidentTime(incident, live?.elapsedMinutes ?? 0)}
                    assignedCount={assignedCount}
                    agencies={CRISIS_RESOURCE_NEEDS[crisis.type] ?? CRISIS_RESOURCE_NEEDS.unknown}
                    onClick={() => onSelectCrisis(crisis.id)}
                  />
                );
              })}

            {incidentFilter !== 'all' && (live?.incidents ?? []).filter((incident) => incident.status === incidentFilter).length === 0 && (
              <EmptyState label={`No ${incidentFilter === 'resolved' ? 'handled' : 'missed'} incidents yet`} />
            )}
          </div>
        )}

        {activeTab === 'trace' && (
          <div className="space-y-2">
            {traceEvents.length === 0 && <EmptyState label="Trace appears after simulation or dispatch" />}
            {traceEvents.slice(-8).reverse().map((event) => (
              <div key={event.id} className="rounded-lg border p-3" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
                <div className="text-[11px] font-semibold" style={{ color: colors.amber }}>
                  {event.phase}
                </div>
                <div className="mt-2 text-[11px] leading-snug" style={{ color: colors.textSecondary }}>
                  {event.decision}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'impact' && (
          <div className="space-y-2">
            {impactSnapshots.length === 0 && <EmptyState label="Impact appears after actions execute" />}
            {impactSnapshots.slice(0, 6).map((snapshot) => (
              <div key={snapshot.actionId} className="rounded-lg border p-3" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
                <div className="text-[11px] font-semibold" style={{ color: colors.amber }}>
                  {snapshot.actionId} to {snapshot.crisisId}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]" style={{ color: colors.textSecondary }}>
                  <StateSummary label="Before" state={snapshot.beforeState} />
                  <StateSummary label="After" state={snapshot.afterState} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

function CommandButton({
  active,
  icon: Icon,
  label,
  onClick,
  disabled = false,
  spin = false,
}: {
  active: boolean;
  icon: ComponentType<{ size?: number; className?: string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  spin?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-10 min-w-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold"
      style={{
        background: active ? colors.amberMuted : colors.raised,
        color: active ? colors.amber : colors.textSecondary,
        border: `1px solid ${active ? colors.borderAmber : colors.borderSubtle}`,
        opacity: disabled ? 0.72 : 1,
      }}
    >
      <Icon size={14} className={spin ? 'animate-spin' : ''} />
      <span className="truncate">{label}</span>
    </button>
  );
}

function RailStat({
  label, value, color, onClick,
}: { label: string; value: number | string; color: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className="min-w-0 rounded-lg px-2 py-2 text-left"
      style={{ background: colors.raised, cursor: onClick ? 'pointer' : 'default' }}
    >
      <div className="text-[10px] leading-tight" style={{ color: colors.textDim }}>{label}</div>
      <div className="truncate text-sm font-semibold leading-tight" style={{ color }}>{value}</div>
    </Tag>
  );
}

function IncidentRow({
  title, severity, severityScore, complexity, timeLabel, assignedCount, agencies, onClick, onDelete,
}: {
  title: string;
  severity: string;
  severityScore: number;
  complexity: string;
  timeLabel: string;
  assignedCount: number;
  agencies: string[];
  onClick: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="w-full rounded-lg border px-3 py-2 text-left" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onClick} className="min-w-0 flex-1 truncate text-left text-sm font-semibold" style={{ color: colors.textPrimary }}>
          {title}
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            className="flex-shrink-0 text-[10px] font-semibold"
            style={{ color: colors.textDim }}
            title="Clear this incident"
            aria-label="Clear this incident"
          >
            ✕
          </button>
        )}
      </div>
      <button type="button" onClick={onClick} className="mt-2 flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left text-[11px]">
        <span style={{ color: getSeverityColor(severity as never) }}>{severity}</span>
        <span style={{ color: colors.amber }}>{severityScore}% severity</span>
        <span style={{ color: colors.textDim }}>{complexity}</span>
        <span style={{ color: colors.textDim }}>{timeLabel}</span>
        <span style={{ color: colors.textDim }}>{assignedCount} unit{assignedCount === 1 ? '' : 's'}</span>
      </button>
      {agencies.length > 1 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {agencies.map((agency) => (
            <span key={agency} className="rounded px-1.5 py-0.5 text-[9px] uppercase tracking-wide" style={{ background: colors.overlay, color: colors.textSecondary }}>
              {agency.replace('_', ' ')}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function formatIncidentTime(runtime: IncidentRuntime | undefined, elapsedMinutes: number): string {
  if (!runtime) return 'not yet revealed';
  if (runtime.status === 'resolved') {
    return `handled in ${Math.round(runtime.responseMinutes ?? (runtime.concludedAtMinute ?? elapsedMinutes) - runtime.revealedAtMinute)}m`;
  }
  if (runtime.status === 'missed') {
    return `missed after ${Math.max(0, Math.round((runtime.concludedAtMinute ?? elapsedMinutes) - runtime.revealedAtMinute))}m`;
  }
  if (runtime.status === 'queued') return 'queued';
  return `${Math.max(0, Math.round(elapsedMinutes - runtime.revealedAtMinute))}m in progress`;
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="rounded-lg border px-3 py-6 text-center text-sm" style={{ borderColor: colors.borderSubtle, color: colors.textDim }}>
      {label}
    </div>
  );
}

function StateSummary({ label, state }: { label: string; state: Record<string, unknown> }) {
  const [first] = Object.entries(state);
  return (
    <div className="rounded-md p-2" style={{ background: colors.overlay }}>
      <div className="text-[10px] font-semibold" style={{ color: label === 'After' ? colors.success : colors.textDim }}>
        {label}
      </div>
      <div className="mt-1 truncate">
        {first ? `${first[0]} ${String(first[1])}` : 'none'}
      </div>
    </div>
  );
}

function formatClock(minutes: number): string {
  const total = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(total / 60).toString().padStart(2, '0');
  const mins = (total % 60).toString().padStart(2, '0');
  return `${hours}:${mins}`;
}

function formatShortTime(timestamp: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}
