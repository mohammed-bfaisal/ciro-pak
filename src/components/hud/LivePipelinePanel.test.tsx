import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LiveIncident } from '../../api/orchestrator';
import { LivePipelinePanel, LivePipelinePanelView } from './LivePipelinePanel';

const SAMPLE_INCIDENT: LiveIncident = {
  incident_id: 'inc-ui-1',
  call_id: 'call-ui-1',
  city: 'karachi',
  title: 'Fire emergency near Empress Market, Saddar, Karachi',
  crisis_type: 'infrastructure',
  severity: 'high',
  status: 'responding',
  caller_number: '+923001234567',
  location: { lat: 24.8622, lng: 67.0281, label: 'Empress Market, Saddar, Karachi' },
  affected_radius_km: 1.2,
  affected_population: 650,
  audio_url: '/api/calls/call-ui-1/audio',
  transcript: 'Empress Market Saddar ke paas aag lag gayi hai, fire brigade bhejen',
  language: 'ur-en',
  verification_status: 'pass',
  verification_score: 0.89,
  verification_reasoning: 'Identified clear emergency type (fire); Grounded to Empress Market',
  verification_flags: [],
  verification_factors: { specificity: 0.34 },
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
};

describe('LivePipelinePanel', () => {
  it('renders waiting state and persistent trace container by default', () => {
    const html = renderToStaticMarkup(<LivePipelinePanel />);
    expect(html).toContain('Live Agentic Pipeline');
    expect(html).toContain('Waiting for incoming emergency call...');
    expect(html).toContain('Live Pipeline Trace');
  });

  it('renders live stages, transcript, verification score, dispatch card, and trace log', () => {
    const html = renderToStaticMarkup(
      <LivePipelinePanelView
        connectionStatus="connected"
        health={{
          phone: { phoneNumber: '+1-555-CIRO-PAK' },
          dispatch: { availableResources: 80 },
        }}
        incidents={[SAMPLE_INCIDENT]}
        activeIncidentId="inc-ui-1"
        traceFeed={[
          {
            id: 'tr-1',
            incident_id: 'inc-ui-1',
            stage: 'verification_completed',
            status: 'completed',
            timestamp: '2026-12-10T15:00:08Z',
            title: 'Verification PASSED (89%)',
            summary: 'Identified clear emergency type (fire)',
            key_output: 'PASS (0.89) -> Empress Market, Saddar, Karachi',
            data: {},
          },
        ]}
        onSelectIncident={() => undefined}
        onApproveIncident={() => undefined}
        onRejectIncident={() => undefined}
        onReleaseUnit={() => undefined}
        onSyncFromRest={() => undefined}
        onUploadCallAudio={async () => SAMPLE_INCIDENT}
        city="karachi"
      />,
    );

    expect(html).toContain('Live Agentic Pipeline');
    expect(html).toContain('WS LIVE');
    expect(html).toContain('Whisper Transcript (Urdu + English)');
    expect(html).toContain('Empress Market Saddar ke paas aag lag gayi hai');
    expect(html).toContain('Zaryab Verification Agent');
    expect(html).toContain('PASS · 89%');
    expect(html).toContain('Karachi Fire Unit - Gulshan-e-Iqbal Fire Station');
    expect(html).toContain('Live Pipeline Trace');
    expect(html).toContain('Verification PASSED (89%)');
  });
});
