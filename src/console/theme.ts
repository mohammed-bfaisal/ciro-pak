// Console colours. They come from the CIRO palette in index.css, never from another product.
export const INCIDENT_COLORS: Record<string, string> = {
  fire: '#ea580c',
  flood: '#60a5fa',
  road_accident: '#f59e0b',
  medical: '#f87171',
  heat_emergency: '#d97706',
  building_collapse: '#a3a3a3',
  power_outage: '#facc15',
  crowd_unrest: '#c084fc',
  disease_cluster: '#34d399',
  unknown: '#737373',
};

export const SEVERITY_RADIUS: Record<string, number> = { low: 7, medium: 9, high: 11, critical: 14 };

export const UNIT_COLORS: Record<string, string> = {
  ambulance: '#f87171',
  fire_truck: '#ea580c',
  rescue_team: '#f59e0b',
  police_unit: '#60a5fa',
  water_tanker: '#38bdf8',
  medical_outreach: '#34d399',
};
