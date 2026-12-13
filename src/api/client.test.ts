import { describe, expect, it, vi } from 'vitest';
import {
  apiFetch,
  apiUrl,
  BackendNotConfiguredError,
  DEFAULT_API_BASE_URL,
  getConfiguredApiBaseUrl,
  resolveSameOrigin,
} from './client';

describe('backend API client', () => {
  it('uses the local orchestrator when no env override is present', () => {
    expect(getConfiguredApiBaseUrl()).toBe(DEFAULT_API_BASE_URL);
  });

  it('normalizes configured backend base URLs', () => {
    expect(getConfiguredApiBaseUrl('https://example.com///')).toBe('https://example.com');
    expect(getConfiguredApiBaseUrl('   ')).toBeNull();
  });

  it('maps the same-origin setting to the page origin and leaves other values alone', () => {
    vi.stubGlobal('window', { location: { origin: 'https://ciro.example.app' } });
    try {
      expect(resolveSameOrigin('same-origin')).toBe('https://ciro.example.app');
      expect(resolveSameOrigin(' Same-Origin ')).toBe('https://ciro.example.app');
      expect(resolveSameOrigin('https://example.com')).toBe('https://example.com');
      expect(resolveSameOrigin(undefined)).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('builds backend URLs only when a base URL is configured', () => {
    expect(apiUrl('/api/health', 'https://example.com')).toBe('https://example.com/api/health');
    expect(() => apiUrl('/api/health', null)).toThrow(BackendNotConfiguredError);
  });

  it('uses a bound default fetch receiver through injected fetch compatibility', async () => {
    const fetcher = vi.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'ok' }),
    })) as unknown as typeof fetch;

    const result = await apiFetch<{ status: string }>('/api/health', {}, {
      baseUrl: 'https://example.com',
      fetcher,
    });

    expect(result.status).toBe('ok');
    expect(fetcher).toHaveBeenCalledWith('https://example.com/api/health', {});
  });
});
