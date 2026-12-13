// A fixed Urdu voice report so the voice flow can be shown without a microphone. It is labelled as a sample everywhere.
import type { VoiceReport } from '../api/voiceReport';
import { useCityStore } from '../store/cityStore';
import { useOpsStore } from '../ops/opsStore';
import { useConsoleStore } from './consoleStore';
import { useSimStore } from './simStore';
import { incidentFromReport } from './VoiceReportButton';

const SAMPLES: Record<string, VoiceReport> = {
  karachi: {
    ok: true, model: 'sample clip', language: 'ur',
    transcript: 'صدر میں ایمپریس مارکیٹ کے پاس ایک گاڑی کو آگ لگ گئی ہے، دو لوگ زخمی ہیں، جلدی مدد بھیجیں',
    english: 'A car has caught fire near Empress Market in Saddar, two people are hurt, please send help quickly.',
    type: 'fire', severity: 'high', place: 'Empress Market, Saddar', injured: '2', hazards: 'vehicle fire',
    summary: 'Vehicle fire near Empress Market with two injured.',
    location: { lat: 24.8556, lon: 67.0288, name: 'Empress Market, Saddar', source: 'sample', confidence: 0.9 },
  },
  islamabad: {
    ok: true, model: 'sample clip', language: 'ur',
    transcript: 'بلیو ایریا میں جناح ایونیو پر دو گاڑیاں ٹکرا گئی ہیں، ایک آدمی بے ہوش ہے',
    english: 'Two cars have collided on Jinnah Avenue in Blue Area, one man is unconscious.',
    type: 'road_accident', severity: 'high', place: 'Jinnah Avenue, Blue Area', injured: '1', hazards: 'blocked road',
    summary: 'Two vehicle collision on Jinnah Avenue with one unconscious.',
    location: { lat: 33.7089, lon: 73.0551, name: 'Jinnah Avenue, Blue Area', source: 'sample', confidence: 0.9 },
  },
};

export function sampleFor(city: string): VoiceReport {
  return SAMPLES[city] ?? SAMPLES.karachi;
}

/** Creates the call and incident from the sample report, the same way a real voice report does. */
export function playSampleVoiceReport(): void {
  const city = useCityStore.getState().city;
  const r = sampleFor(city);
  const made = incidentFromReport(r, city);
  if (!made) return;
  made.events.forEach((e) => useOpsStore.getState().applyLocal(e));
  useConsoleStore.getState().selectIncident(made.incidentId);
  useSimStore.getState().set({ focus: { lat: r.location!.lat, lon: r.location!.lon, n: Date.now() } });
  useConsoleStore.getState().setNotice('Sample Urdu voice report. No microphone used, the clip is a fixed demo');
}
