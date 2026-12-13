import { describe, expect, it } from 'vitest';
import { incidentFromReport } from './VoiceReportButton';
import { sampleFor } from './voiceSample';

describe('voice sample', () => {
  it('builds a call and an incident from the sample', () => {
    const made = incidentFromReport(sampleFor('karachi'), 'karachi');
    expect(made?.events.map((e) => e.type)).toEqual(['call.received', 'call.transcript.final', 'incident.created']);
  });
  it('falls back to Karachi for other cities', () => {
    expect(sampleFor('lahore').place).toBe('Empress Market, Saddar');
  });
});
