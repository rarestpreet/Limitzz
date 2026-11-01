const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim();

export interface ApiError extends Error {
  status?: number;
  /** Seconds until the action may be retried (auth lockouts, OTP throttling, quotas). */
  retryAfterSeconds?: number;
  isQuotaError?: boolean;
  isAuthError?: boolean;
}

const COOLDOWN_SUFFIX = /\s*\(cooldown: (\d+) ms, remaining: -?\d+\)\s*$/;

/**
 * Seconds to wait before retrying. Prefers the Retry-After header; falls back to the
 * cooldown embedded in the message, since browsers hide Retry-After on cross-origin
 * responses unless the API exposes it.
 */
export function readRetryAfter(response: Response, message?: string): number | undefined {
  const header = response.headers.get('Retry-After');
  if (header && /^\d+$/.test(header.trim())) return parseInt(header, 10);
  const cooldown = message?.match(COOLDOWN_SUFFIX);
  if (cooldown) return Math.ceil(parseInt(cooldown[1], 10) / 1000);
  const wait = message?.match(/wait (\d+) seconds/i);
  if (wait) return parseInt(wait[1], 10);
  return undefined;
}

/** Removes the internal "(cooldown: … ms, remaining: …)" suffix from server messages. */
export function cleanMessage(message: string): string {
  return message.replace(COOLDOWN_SUFFIX, '').trim();
}

export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('limitzz_token');
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `HTTP Error ${response.status}: ${response.statusText}`;
    let errorTitle: string | undefined;
    try {
      const data = await response.json();
      errorTitle = data.error;
      if (data.message) {
        errorMessage = data.message;
      } else if (typeof data === 'string') {
        errorMessage = data;
      }
    } catch {
      try {
        const text = await response.text();
        if (text) errorMessage = text;
      } catch {
        // ignore fallback
      }
    }

    if (response.status === 401) {
      // Session expired or invalid
      localStorage.removeItem('limitzz_token');
      localStorage.removeItem('limitzz_user');
      window.dispatchEvent(new Event('limitzz_auth_change'));
    }

    const error = new Error(cleanMessage(errorMessage)) as ApiError;
    error.status = response.status;
    error.retryAfterSeconds = readRetryAfter(response, errorMessage);
    // 403 with "Quota Exceeded" means a plan allowance ran out, not a permissions problem
    error.isQuotaError = response.status === 403 && /quota/i.test(errorMessage + ' ' + (errorTitle ?? ''));
    throw error;
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}
