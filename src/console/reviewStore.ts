// Operator decisions on incidents the commander agent flagged for human review.
import { create } from 'zustand';

export type ReviewDecision = 'approved' | 'overridden';
interface ReviewState {
  decided: Record<string, { decision: ReviewDecision; at: string }>;
  decide: (incidentId: string, decision: ReviewDecision) => void;
}

export const useReviewStore = create<ReviewState>((set) => ({
  decided: {},
  decide: (incidentId, decision) => set((s) => ({ decided: { ...s.decided, [incidentId]: { decision, at: new Date().toISOString() } } })),
}));

/** True while an incident has flags from the agents and no operator decision yet. */
export function needsReview(flags: string[] | undefined, decided: boolean): boolean {
  return !!flags && flags.length > 0 && !decided;
}
