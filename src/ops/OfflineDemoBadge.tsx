// Shown whenever the console is fed from the bundled shift instead of the orchestrator (FR-MODE-005).
export function OfflineDemoBadge({ className = '' }: { className?: string }) {
  return (
    <span
      role="status"
      title="The orchestrator is not reachable. You are watching a scripted demo shift with fictional calls."
      className={`inline-flex items-center gap-1.5 rounded-full border border-amber-500/60 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-400 ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />
      Offline demo
    </span>
  );
}
