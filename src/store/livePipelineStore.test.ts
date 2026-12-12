import { afterEach, describe, expect, it } from 'vitest';
import type { LiveIncident } from '../api/orchestrator';
import { getResources } from '../data/cityData';
import { useCityStore } from './cityStore';
import { useCrisisStore } from './crisisStore';
import { syncIncidentToMapStores, useLivePipelineStore } from './livePipelineStore';
import { useResourceStore } from './resourceStore';
import { useSignalStore } from './signalStore';

function buildIncident(overrides: Partial<LiveIncident> = {}): LiveIncident {
  return {
    incident_id: 'inc-live-001',
    call_id: 'call-live-001',
    city: 'karachi',
    title: 'Fire emergency near Empress Market, Saddar, Karachi',
    crisis_type: 'infrastructure',
    severity: 'high',
    status: 'responding',
    caller_number: '+923001234567',
    location: {
      lat: 24.8622,
      lng: 67.0281,
      label: 'Empress Market, Saddar, Karachi',
    },
    affected_radius_km: 1.2,
    affected_population: 650,
    audio_url: '/api/calls/call-live-001/audio',
    transcript: 'Saddar Empress Market ke paas aag lag gayi hai, fire truck bhejen',
    language: 'ur-en',
    verification_status: 'pass',
    verification_score: 0.88,
    verification_reasoning: 'Identified clear emergency type (fire); Grounded to Empress Market',
    verification_flags: [],
    verification_factors: { specificity: 0.34, geographic_clarity: 0.28 },
    selected_resource_id: 'karachi-fire-truck',
    selected_resource_label: 'Karachi Fire Unit - Gulshan-e-Iqbal Fire Station',
    selected_resource_type: 'fire_truck',
    route_coordinates: [
      [67.091135, 24.913734],
      [67.0281, 24.8622],
    ],
    route_provider: 'osrm',
    eta_seconds: 420,
    eta_minutes: 7,
    distance_km: 8.56,
    requires_approval: false,
    current_stage: 'dispatch_completed',
    stage_statuses: {
      call_connected: 'completed',
      recording_started: 'completed',
      recording_saved: 'completed',
      transcription_started: 'completed',
      transcription_completed: 'completed',
      verification_started: 'completed',
      verification_completed: 'completed',
      resource_selected: 'completed',
      dispatch_completed: 'completed',
    },
    trace: [],
    created_at: '2026-12-10T15:00:00Z',
    updated_at: '2026-12-10T15:00:10Z',
    ...overrides,
  };
}

describe('livePipelineStore map synchronization', () => {
  afterEach(() => {
    useLivePipelineStore.getState().resetLocal();
    useCrisisStore.getState().reset();
    useSignalStore.getState().reset();
    useResourceStore.getState().reset();
    useCityStore.getState().setCity('karachi');
  });

  it('syncs verified dispatched incident into signal, crisis, and resource stores for map animation', () => {
    useCityStore.getState().setCity('karachi');
    useResourceStore.getState().setResources(getResources('karachi'));

    const incident = buildIncident();
    syncIncidentToMapStores(incident);

    const signals = useSignalStore.getState().signals;
    expect(signals).toHaveLength(1);
    expect(signals[0].source).toBe('emergency_call');
    expect(signals[0].credibilityScore).toBe(0.88);

    const crises = useCrisisStore.getState().crises;
    expect(crises).toHaveLength(1);
    expect(crises[0].verificationStatus).toBe('verified');
    expect(crises[0].status).toBe('responding');

    const unit = useResourceStore.getState().resources.find((r) => r.id === 'karachi-fire-truck');
    expect(unit?.status).toBe('en_route');
    expect(unit?.assignedCrisisId).toBe('inc-live-001');
    expect(unit?.routeCoordinates).toHaveLength(2);
    expect(useResourceStore.getState().simulationRunning).toBe(true);
  });

  it('marks rejected call as false_alarm and never dispatches a resource', () => {
    useCityStore.getState().setCity('karachi');
    useResourceStore.getState().setResources(getResources('karachi'));

    const rejected = buildIncident({
      incident_id: 'inc-bad-001',
      call_id: 'call-bad-001',
      status: 'flagged_rejected',
      verification_status: 'fail',
      verification_score: 0.21,
      verification_flags: ['conflicting_locations', 'self_contradiction_or_retraction'],
      selected_resource_id: null,
      selected_resource_label: null,
      route_coordinates: null,
    });

    syncIncidentToMapStores(rejected);

    const crises = useCrisisStore.getState().crises;
    expect(crises[0].status).toBe('false_alarm');
    expect(crises[0].verificationStatus).toBe('retracted');

    const busy = useResourceStore.getState().resources.filter((r) => r.status !== 'available');
    expect(busy).toHaveLength(0);
  });
});
