import type { Resource } from '../../types';
import { Badge } from '../ui/Badge';
import { colors, getStatusColor } from '../../constants/colors';
import { capitalize, formatRouteEta, getOccupancyPercent } from '../../utils/formatting';
import { getNearbyFacilities } from '../../utils/facilities';
import { Truck, Shield, Heart, Flame, Droplets, Radio, Navigation, MapPinned } from 'lucide-react';

const typeIcons: Record<string, typeof Truck> = {
  ambulance: Heart,
  police_unit: Shield,
  rescue_team: Navigation,
  fire_truck: Flame,
  medical_outreach: Heart,
  water_tanker: Droplets,
  drone: Radio,
};

interface ResourceCardProps {
  resource: Resource;
  allResources?: Resource[];
}

export function ResourceCard({ resource, allResources = [] }: ResourceCardProps) {
  const Icon = typeIcons[resource.type] || Truck;
  const statusColor = getStatusColor(resource.status);
  const occupancy = getOccupancyPercent(resource);
  const nearbyFacilities = getNearbyFacilities(resource, allResources);
  const remainingEtaSeconds = (resource.etaSeconds ?? ((resource.etaMinutes ?? 0) * 60)) * (1 - resource.movementProgress);
  const routeBadge = resource.routeProvider === 'google'
    ? `Google traffic${resource.trafficDelaySeconds ? ` +${Math.ceil(resource.trafficDelaySeconds / 60)}m` : ''}`
    : resource.routeProvider === 'osrm'
      ? 'OSRM fallback'
      : undefined;

  return (
    <div
      className="p-3 rounded-lg border flex items-center gap-3"
      style={{
        background: colors.raised,
        borderColor: colors.borderDefault,
        borderLeft: `3px solid ${statusColor}`,
      }}
    >
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
        style={{ background: statusColor + '18', color: statusColor }}
      >
        <Icon size={18} />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <span className="text-sm font-medium truncate" style={{ color: colors.textPrimary }}>
            {resource.label}
          </span>
          <Badge label={resource.status} variant="status" />
        </div>
        <div className="flex items-center gap-3 text-[11px]" style={{ color: colors.textDim }}>
          <span>{capitalize(resource.type)}</span>
          {(resource.etaSeconds || resource.etaMinutes) && <span>ETA: {formatRouteEta(remainingEtaSeconds)}</span>}
          {routeBadge && <span style={{ color: resource.routeProvider === 'google' ? colors.success : colors.textDim }}>{routeBadge}</span>}
          <span>📍 {resource.location.label}</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1.5 flex-1 rounded-full overflow-hidden" style={{ background: colors.overlay }}>
            <div className="h-full rounded-full" style={{ width: `${occupancy}%`, background: statusColor }} />
          </div>
          <span className="text-[10px] flex-shrink-0" style={{ color: colors.textDim }}>{occupancy}% busy</span>
        </div>
        {nearbyFacilities.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]" style={{ color: colors.textDim }}>
            <MapPinned size={11} style={{ flexShrink: 0 }} />
            {nearbyFacilities.map((facility) => (
              <span key={facility.label}>
                {facility.kind} - {facility.label} ({facility.distanceKm.toFixed(1)}km)
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
