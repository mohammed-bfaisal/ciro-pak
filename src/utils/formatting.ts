export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function formatNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toString();
}

export function formatCurrency(pkr: number): string {
  return `PKR ${pkr.toLocaleString()}`;
}

export function formatRouteEta(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  if (seconds < 600) {
    const minutesPart = Math.floor(seconds / 60);
    const secondsPart = seconds % 60;
    return `${minutesPart}:${secondsPart.toString().padStart(2, '0')}`;
  }
  return `${Math.ceil(seconds / 60)} min`;
}

export function capitalize(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * How busy a unit is right now, 0-100. Prefers currentLoad/capacity;
 * falls back to a status-based estimate when capacity isn't tracked.
 */
export function getOccupancyPercent(resource: { status: string; capacity?: number; currentLoad?: number }): number {
  // currentLoad is tracked separately from dispatch status and is 0 for every resource in this
  // app's data today, so only trust the capacity ratio once something has actually set a load;
  // otherwise fall back to the dispatch-status estimate below, which is what actually reflects
  // whether a unit is free or occupied right now.
  if (resource.currentLoad && resource.capacity && resource.capacity > 0) {
    return Math.max(0, Math.min(100, Math.round((resource.currentLoad / resource.capacity) * 100)));
  }
  switch (resource.status) {
    case 'available': return 0;
    case 'returning': return 35;
    case 'dispatched': return 60;
    case 'en_route': return 80;
    case 'on_scene': return 100;
    default: return 0;
  }
}

