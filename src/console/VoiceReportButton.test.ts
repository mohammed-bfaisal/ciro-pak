import { describe, expect, it } from 'vitest';
import { incidentFromReport } from './VoiceReportButton';

describe('incidentFromReport', () => {
  it('makes a call and an incident at the resolved place', () => {
    const m = incidentFromReport({ ok: true, transcript: 'Saddar mein aag', english: 'Fire in Saddar', type: 'fire', severity: 'high', place: 'Saddar', hazards: 'smoke',
      location: { lat: 24.86, lon: 67.03, name: 'Saddar', source: 'gazetteer', confidence: 0.85 } }, 'karachi');
    expect(m?.events.map((e) => e.type)).toEqual(['call.received', 'call.transcript.final', 'incident.created']);
    const inc = m!.events[2].incident as { type: string; priority: number; location: { lat: number } };
    expect(inc.type).toBe('fire'); expect(inc.priority).toBe(75); expect(inc.location.lat).toBe(24.86);
  });
  it('returns null on a failed report', () => {
    expect(incidentFromReport({ ok: false, error: 'x' }, 'karachi')).toBeNull();
  });
});
