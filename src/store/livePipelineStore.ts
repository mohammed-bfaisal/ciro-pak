import { create } from 'zustand';
import {
  approveLiveDispatch,
  fetchLiveIncidents,
  fetchLiveResources,
  fetchOrchestratorHealth,
  getOrchestratorWsUrl,
  ingestCallAudio,
  rejectLiveDispatch,
  releaseLiveResource,
  type LiveIncident,
  type LiveResource,
  type LiveTraceEvent,
  type OrchestratorHealth,
  type PipelineWsPayload,
} from '../api/orchestrator';
import { ALL_CITIES } from '../data/cities';
import { useCityStore } from './cityStore';
import { useCrisisStore } from './crisisStore';
import { useResourceStore } from './resourceStore';
import { useSessionStore } from './sessionStore';
import { useSignalStore } from './signalStore';
import type { City, Crisis, CrisisType, Resource, Signal } from '../types';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

interface LivePipelineState {
  connectionStatus: WsConnectionStatus;
  health: OrchestratorHealth | null;
  incidents: LiveIncident[];
  activeIncidentId: string | null;
  liveResources: LiveResource[];
  traceFeed: LiveTraceEvent[];
  lastSyncedAt: string | null;
  lastError: string | null;

  connect: () => void;
  disconnect: () => void;
  syncFromRest: () => Promise<void>;
  selectIncident: (incidentId: string | null) => void;
  approveIncident: (incidentId: string) => Promise<void>;
  rejectIncident: (incidentId: string, reason?: string) => Promise<void>;
  releaseUnit: (resourceId: string) => Promise<void>;
  uploadCallAudio: (
    file: Blob,
    options?: {
      filename?: string;
      callerNumber?: string;
      city?: string;
      durationSeconds?: number;
      languageHint?: string;
    },
  ) => Promise<LiveIncident>;
  resetLocal: () => void;
}

let activeSocket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let reconnectAttempts = 0;
let manualDisconnect = false;
const dispatchedIncidentKeys = new Set<string>();

function isValidCity(candidate: string): candidate is City {
  return (ALL_CITIES as readonly string[]).includes(candidate);
}

function mapCrisisType(raw: string): CrisisType {
  const valid: CrisisType[] = [
    'flood',
    'heatwave',
    'accident',
    'infrastructure',
    'power_outage',
    'protest',
    'disease_cluster',
    'unknown',
  ];
  if (raw === 'fire') return 'infrastructure';
  return (valid as string[]).includes(raw) ? (raw as CrisisType) : 'unknown';
}

export function syncIncidentToMapStores(
  incident: LiveIncident,
  options: { focusCity?: boolean } = {},
): void {
  const targetCity = isValidCity(incident.city) ? incident.city : useCityStore.getState().city;
  if (options.focusCity && useCityStore.getState().city !== targetCity) {
    useCityStore.getState().setCity(targetCity);
  }

  // Only mutate map stores when incident belongs to the active city (or was explicitly focused)
  if (useCityStore.getState().city !== targetCity) {
    return;
  }

  // 1. Upsert emergency_call signal
  const signal: Signal = {
    id: `live-sig-${incident.call_id}`,
    source: 'emergency_call',
    content: incident.transcript || `Incoming call from ${incident.caller_number} (${incident.status})`,
    location: {
      lat: incident.location.lat,
      lng: incident.location.lng,
      label: incident.location.label,
    },
    timestamp: incident.created_at,
    credibilityScore: incident.verification_score ?? 0.5,
    urgencyScore: incident.severity === 'critical' ? 0.95 : incident.severity === 'high' ? 0.85 : 0.6,
    isFlagged: incident.verification_status === 'fail' || incident.verification_flags.length > 0,
    rawData: {
      callId: incident.call_id,
      callerNumber: incident.caller_number,
      language: incident.language,
      verificationFlags: incident.verification_flags,
    },
  };
  useSignalStore.getState().upsertSignal(signal);

  // 2. Upsert crisis marker
  const crisisStatus: Crisis['status'] =
    incident.status === 'responding'
      ? 'responding'
      : incident.status === 'resolved'
        ? 'resolved'
        : incident.status === 'flagged_rejected'
          ? 'false_alarm'
          : incident.verification_status === 'pass'
            ? 'active'
            : 'detecting';

  const verificationStatus: Crisis['verificationStatus'] =
    incident.verification_status === 'pass'
      ? 'verified'
      : incident.verification_status === 'fail'
        ? 'retracted'
        : 'unverified';

  const existingCrisis = useCrisisStore
    .getState()
    .crises.find((c) => c.id === incident.incident_id);

  const crisisPayload: Crisis = {
    id: incident.incident_id,
    type: mapCrisisType(incident.crisis_type),
    title: incident.title,
    location: {
      lat: incident.location.lat,
      lng: incident.location.lng,
      label: incident.location.label,
      affectedRadiusKm: incident.affected_radius_km,
    },
    severity: incident.severity,
    confidenceScore: incident.verification_score ?? 0.5,
    confidenceHistory: existingCrisis?.confidenceHistory ?? [
      { t: incident.updated_at, v: incident.verification_score ?? 0.5 },
    ],
    status: crisisStatus,
    detectedAt: incident.created_at,
    estimatedDuration: incident.eta_minutes ? `${incident.eta_minutes + 15} mins` : 'Active call',
    affectedPopulation: incident.affected_population,
    spreadRisk: incident.severity === 'critical' ? 'expanding' : 'contained',
    signalIds: [signal.id],
    conflictingSignalIds: incident.verification_flags.length > 0 ? [signal.id] : [],
    verificationStatus,
    agentReasoning:
      incident.verification_reasoning ??
      'Live call received; awaiting Whisper transcript and verification scoring.',
    actions: existingCrisis?.actions ?? [],
    stakeholderMessages: existingCrisis?.stakeholderMessages ?? [],
    city: targetCity,
  };

  if (existingCrisis) {
    useCrisisStore.getState().updateCrisis(incident.incident_id, crisisPayload);
  } else {
    useCrisisStore.getState().addCrisis(crisisPayload);
  }

  // 3. Trigger real map route & vehicle animation when backend dispatches a unit
  if (
    incident.selected_resource_id &&
    incident.status === 'responding' &&
    !dispatchedIncidentKeys.has(`${incident.incident_id}:${incident.selected_resource_id}`)
  ) {
    const resourceStore = useResourceStore.getState();
    const targetUnit = resourceStore.resources.find((r) => r.id === incident.selected_resource_id);
    if (targetUnit) {
      dispatchedIncidentKeys.add(`${incident.incident_id}:${incident.selected_resource_id}`);
      const etaSeconds = incident.eta_seconds ?? (incident.eta_minutes ? incident.eta_minutes * 60 : 180);
      const routeProvider: Resource['routeProvider'] =
        incident.route_provider === 'google' ? 'google' : 'osrm';
      resourceStore.dispatchUnit(
        targetUnit.id,
        incident.incident_id,
        {
          lat: incident.location.lat,
          lng: incident.location.lng,
          label: incident.location.label,
        },
        etaSeconds,
        incident.route_coordinates ?? undefined,
        {
          provider: routeProvider,
          etaSeconds,
          etaMinutes: incident.eta_minutes ?? Math.max(1, Math.ceil(etaSeconds / 60)),
        },
      );
    }
  }
}

function upsertIncidentList(list: LiveIncident[], item: LiveIncident): LiveIncident[] {
  const idx = list.findIndex((x) => x.incident_id === item.incident_id);
  if (idx === -1) return [item, ...list];
  const next = [...list];
  next[idx] = item;
  return next;
}

function upsertResourceList(list: LiveResource[], item: LiveResource): LiveResource[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  const next = [...list];
  next[idx] = item;
  return next;
}

export const useLivePipelineStore = create<LivePipelineState>((set, get) => ({
  connectionStatus: 'disconnected',
  health: null,
  incidents: [],
  activeIncidentId: null,
  liveResources: [],
  traceFeed: [],
  lastSyncedAt: null,
  lastError: null,

  connect: () => {
    manualDisconnect = false;
    if (typeof WebSocket === 'undefined') return;
    if (activeSocket && (activeSocket.readyState === WebSocket.OPEN || activeSocket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    const prevStatus = get().connectionStatus;
    set({
      connectionStatus: prevStatus === 'reconnecting' ? 'reconnecting' : 'connecting',
    });

    const wsUrl = getOrchestratorWsUrl();
    const ws = new WebSocket(wsUrl);
    activeSocket = ws;

    ws.onopen = () => {
      reconnectAttempts = 0;
      set({ connectionStatus: 'connected', lastError: null });
      void get().syncFromRest();

      if (pingTimer !== null) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (activeSocket?.readyState === WebSocket.OPEN) {
          activeSocket.send('ping');
        }
      }, 20_000);
    };

    ws.onmessage = (msgEvent) => {
      try {
        const payload = JSON.parse(String(msgEvent.data)) as PipelineWsPayload;

        if (payload.type === 'pong') return;

        if (payload.type === 'snapshot') {
          const snapIncidents = (payload.data.incidents as LiveIncident[] | undefined) ?? [];
          const snapResources = (payload.data.resources as LiveResource[] | undefined) ?? [];
          const allTraces = snapIncidents
            .flatMap((inc) => inc.trace ?? [])
            .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

          set((state) => ({
            incidents: snapIncidents,
            liveResources: snapResources,
            activeIncidentId: state.activeIncidentId ?? snapIncidents[0]?.incident_id ?? null,
            traceFeed: allTraces.slice(-50),
            lastSyncedAt: new Date().toISOString(),
          }));

          snapIncidents.forEach((inc) => syncIncidentToMapStores(inc));
          return;
        }

        if (payload.resource) {
          set((state) => ({
            liveResources: upsertResourceList(state.liveResources, payload.resource!),
          }));
        }

        if (payload.incident) {
          const inc = payload.incident;
          const isNewIncident = !get().incidents.some((x) => x.incident_id === inc.incident_id);
          set((state) => ({
            incidents: upsertIncidentList(state.incidents, inc),
            activeIncidentId: isNewIncident ? inc.incident_id : (state.activeIncidentId ?? inc.incident_id),
            lastSyncedAt: new Date().toISOString(),
          }));

          syncIncidentToMapStores(inc, { focusCity: isNewIncident });
        }

        if (payload.trace_event) {
          const ev = payload.trace_event;
          set((state) => {
            const exists = state.traceFeed.some((item) => item.id === ev.id);
            if (exists) return state;
            return {
              traceFeed: [...state.traceFeed, ev].slice(-60),
            };
          });

          useSessionStore.getState().addTraceEvents([
            {
              id: ev.id,
              phase: ev.title,
              observation: ev.summary,
              inference: `Stage ${ev.stage} (${ev.status})`,
              decision: ev.key_output || ev.summary,
              execution: `Incident ${ev.incident_id}`,
              timestamp: ev.timestamp,
            },
          ]);
        }
      } catch {
        // Ignore malformed WS payloads cleanly
      }
    };

    ws.onerror = () => {
      set({ lastError: 'Orchestrator WebSocket connection error' });
    };

    ws.onclose = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      activeSocket = null;
      if (manualDisconnect) {
        set({ connectionStatus: 'disconnected' });
        return;
      }
      const delayMs = Math.min(10_000, 1000 * 2 ** reconnectAttempts);
      reconnectAttempts += 1;
      set({ connectionStatus: 'reconnecting' });
      reconnectTimer = window.setTimeout(() => {
        get().connect();
      }, delayMs);
    };
  },

  disconnect: () => {
    manualDisconnect = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    if (activeSocket) {
      activeSocket.close();
      activeSocket = null;
    }
    set({ connectionStatus: 'disconnected' });
  },

  syncFromRest: async () => {
    try {
      const [health, incidents, resources] = await Promise.all([
        fetchOrchestratorHealth(),
        fetchLiveIncidents().catch(() => get().incidents),
        fetchLiveResources().catch(() => get().liveResources),
      ]);
      const allTraces = incidents
        .flatMap((inc) => inc.trace ?? [])
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

      set((state) => ({
        health,
        incidents,
        liveResources: resources,
        activeIncidentId: state.activeIncidentId ?? incidents[0]?.incident_id ?? null,
        traceFeed: allTraces.length > 0 ? allTraces.slice(-50) : state.traceFeed,
        lastSyncedAt: new Date().toISOString(),
        lastError: health ? null : 'Orchestrator offline',
      }));
      incidents.forEach((inc) => syncIncidentToMapStores(inc));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Sync failed' });
    }
  },

  selectIncident: (incidentId) => {
    set({ activeIncidentId: incidentId });
    if (!incidentId) return;
    const found = get().incidents.find((inc) => inc.incident_id === incidentId);
    if (found) {
      syncIncidentToMapStores(found, { focusCity: true });
      useCrisisStore.getState().selectCrisis(found.incident_id);
    }
  },

  approveIncident: async (incidentId) => {
    const updated = await approveLiveDispatch(incidentId);
    set((state) => ({
      incidents: upsertIncidentList(state.incidents, updated),
      lastSyncedAt: new Date().toISOString(),
    }));
    syncIncidentToMapStores(updated, { focusCity: true });
  },

  rejectIncident: async (incidentId, reason = 'Rejected by dispatcher') => {
    const updated = await rejectLiveDispatch(incidentId, reason);
    set((state) => ({
      incidents: upsertIncidentList(state.incidents, updated),
      lastSyncedAt: new Date().toISOString(),
    }));
    syncIncidentToMapStores(updated);
  },

  releaseUnit: async (resourceId) => {
    const released = await releaseLiveResource(resourceId);
    set((state) => ({
      liveResources: upsertResourceList(state.liveResources, released),
    }));
    useResourceStore.getState().updateStatus(resourceId, 'available');
  },

  uploadCallAudio: async (file, options = {}) => {
    const inc = await ingestCallAudio(file, options);
    set((state) => ({
      incidents: upsertIncidentList(state.incidents, inc),
      activeIncidentId: inc.incident_id,
      lastSyncedAt: new Date().toISOString(),
    }));
    syncIncidentToMapStores(inc, { focusCity: true });
    return inc;
  },

  resetLocal: () => {
    dispatchedIncidentKeys.clear();
    set({
      incidents: [],
      activeIncidentId: null,
      traceFeed: [],
      lastSyncedAt: null,
    });
  },
}));
