import type { Signal, Crisis, City } from '../../types';
import { getCrises } from '../../data/cityData';

const SEVERITY_BASE: Record<Crisis['severity'], number> = {
  low: 28,
  medium: 50,
  high: 72,
  critical: 90,
};

/**
 * Severity is a distinct percentage estimate of how bad the incident itself is
 * (blast radius, population at risk, spread risk) — separate from confidenceScore,
 * which measures how much we trust the signals reporting it ("Trust").
 */
export function computeSeverityScore(crisis: Pick<Crisis, 'severity' | 'affectedPopulation' | 'spreadRisk'>): number {
  const base = SEVERITY_BASE[crisis.severity];
  const populationBoost = Math.min(8, Math.log10(Math.max(10, crisis.affectedPopulation)) * 2);
  const spreadBoost = crisis.spreadRisk === 'expanding' ? 6 : crisis.spreadRisk === 'unknown' ? 2 : 0;
  return Math.max(1, Math.min(100, Math.round(base + populationBoost + spreadBoost)));
}

/** Use this everywhere severity% is displayed — covers crises loaded straight from scenario data (no severityScore yet). */
export function getCrisisSeverityScore(crisis: Pick<Crisis, 'severity' | 'affectedPopulation' | 'spreadRisk' | 'severityScore'>): number {
  return crisis.severityScore ?? computeSeverityScore(crisis);
}

export function crisisDetectionAgent(fusedSignals: Signal[], city: City): Crisis[] {
  // Use pre-computed crises from scenario data
  // In a real system, this would cluster signals by proximity, classify crisis types,
  // and estimate severity + confidence scores dynamically.
  const crises = getCrises(city);

  // Attach the fused signal IDs to verify the pipeline
  return crises.map((crisis) => {
    // Calculate real-time confidence from fused signals
    const crisisSignals = fusedSignals.filter((s) => crisis.signalIds.includes(s.id));
    const avgCredibility =
      crisisSignals.length > 0
        ? crisisSignals.reduce((sum, s) => sum + s.credibilityScore, 0) / crisisSignals.length
        : crisis.confidenceScore;

    // Conflicting signals reduce confidence
    const conflictingSignals = fusedSignals.filter((s) => crisis.conflictingSignalIds.includes(s.id));
    const conflictPenalty = conflictingSignals.reduce((sum, s) => sum + s.credibilityScore * 0.1, 0);

    const adjustedConfidence = Math.min(1, Math.max(0, avgCredibility - conflictPenalty));

    return {
      ...crisis,
      confidenceScore: parseFloat(adjustedConfidence.toFixed(2)),
      severityScore: computeSeverityScore(crisis),
      confidenceHistory: [
        ...crisis.confidenceHistory,
        { t: new Date().toISOString().slice(11, 16), v: adjustedConfidence },
      ],
    };
  });
}
