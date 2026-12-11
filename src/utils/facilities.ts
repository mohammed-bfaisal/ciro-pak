import type { Resource } from '../types';
import { haversineDistance } from './geo';

export interface NearbyFacility {
  label: string;
  kind: 'Hospital' | 'Police station' | 'Fire station';
  distanceKm: number;
}

const FACILITY_KIND_BY_RESOURCE_TYPE: Partial<Record<Resource['type'], NearbyFacility['kind']>> = {
  ambulance: 'Hospital',
  medical_outreach: 'Hospital',
  police_unit: 'Police station',
  fire_truck: 'Fire station',
};

/**
 * Derives nearby relevant facilities for a resource (e.g. hospitals for an ambulance)
 * from the home locations of other resources already in the fleet — every unit's
 * home base IS a real facility (hospital / police station / fire station), sourced
 * from OpenStreetMap, so no extra data is needed.
 */
export function getNearbyFacilities(resource: Resource, allResources: Resource[], limit = 2): NearbyFacility[] {
  const origin = resource.currentPosition ?? resource.location;
  const seenLabels = new Set<string>([resource.location.label]);
  const candidates: NearbyFacility[] = [];

  for (const other of allResources) {
    if (other.id === resource.id) continue;
    const kind = FACILITY_KIND_BY_RESOURCE_TYPE[other.type];
    if (!kind) continue;
    if (seenLabels.has(other.location.label)) continue;
    seenLabels.add(other.location.label);
    candidates.push({
      label: other.location.label,
      kind,
      distanceKm: haversineDistance(origin.lat, origin.lng, other.location.lat, other.location.lng),
    });
  }

  return candidates
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}
