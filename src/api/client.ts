export class BackendNotConfiguredError extends Error {
  constructor() {
    super('VITE_API_BASE_URL is not configured');
    this.name = 'BackendNotConfiguredError';
  }
}

export interface ApiClientOptions {
  baseUrl?: string | null;
  fetcher?: typeof fetch;
}

// The Node service is retired (T-08). Routes, weather, traffic and the OpenRouter proxy now live in the orchestrator.
export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8000';

// The value "same-origin" means the API is served by the same host as the page (the Vercel build).
export function resolveSameOrigin(value: string | undefined): string | undefined {
  if (value?.trim().toLowerCase() === 'same-origin' && typeof window !== 'undefined') return window.location.origin;
  return value;
}

export function getConfiguredApiBaseUrl(raw?: string | null): string | null {
  const envBaseUrl = resolveSameOrigin(import.meta.env.VITE_API_BASE_URL as string | undefined);
  // In dev with nothing configured, use the page origin. Vite proxies /api to the orchestrator (ADR-005).
  const devOrigin = import.meta.env.DEV && typeof window !== 'undefined' ? window.location.origin : undefined;
  const configured = raw ?? envBaseUrl ?? devOrigin ?? DEFAULT_API_BASE_URL;
  const cleaned = configured?.trim();
  if (!cleaned) return null;
  return cleaned.replace(/\/+$/, '');
}

export function apiUrl(path: string, baseUrl = getConfiguredApiBaseUrl()): string {
  if (!baseUrl) throw new BackendNotConfiguredError();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  options: ApiClientOptions = {},
): Promise<T> {
  const fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
  const baseUrl = Object.prototype.hasOwnProperty.call(options, 'baseUrl')
    ? options.baseUrl
    : getConfiguredApiBaseUrl();
  const url = apiUrl(path, baseUrl);
  const token = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim();
  const headers = token ? { ...(init.headers as Record<string, string> | undefined), 'X-API-Token': token } : init.headers;
  const response = await fetcher(url, { ...init, headers });
  if (!response.ok) {
    throw new Error(`Backend API ${response.status}`);
  }
  return await response.json() as T;
}

export function isBackendConfigured(baseUrl = getConfiguredApiBaseUrl()): boolean {
  return Boolean(baseUrl);
}
