import { apiFetch, type ApiClientOptions } from './client';

export interface BackendHealth {
  status: 'ok';
  service: string;
  timestamp: string;
  features: {
    weatherProxy: boolean;
    trafficProxy: boolean;
    routingProxy: boolean;
    openrouterProxy: boolean;
  };
}

export async function fetchBackendHealth(options: ApiClientOptions = {}): Promise<BackendHealth | null> {
  try {
    const h = await apiFetch<BackendHealth>('/api/health', {}, options);
    // A proxy that answers with something else (an HTML page, an error object) is not a healthy backend.
    return h && h.status === 'ok' && h.features && typeof h.features === 'object' ? h : null;
  } catch {
    return null;
  }
}
