import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { useSimStore } from '../simStore';

/** The flagged vehicle moving on the map while the police unit drives to it. */
export function useSpeederMarker(map: maplibregl.Map | null): void {
  const speeder = useSimStore((s) => s.speeder);
  const marker = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!map) return;
    if (!speeder) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) {
      const el = document.createElement('div');
      el.className = 'pointer-events-none flex flex-col items-center';
      el.innerHTML = '<div class="sim-speeder-label whitespace-nowrap rounded bg-red-500 px-1.5 py-0.5 text-[11px] font-bold text-white shadow"></div><div class="mt-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500 shadow-[0_0_0_6px_rgba(239,68,68,0.35)]"></div>';
      marker.current = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([speeder.lon, speeder.lat]).addTo(map);
    }
    marker.current.setLngLat([speeder.lon, speeder.lat]);
    const label = marker.current.getElement().querySelector('.sim-speeder-label');
    if (label) label.textContent = `SPEEDER ${speeder.kmh} km/h`;
  }, [map, speeder]);
  useEffect(() => () => { marker.current?.remove(); marker.current = null; }, []);
}
