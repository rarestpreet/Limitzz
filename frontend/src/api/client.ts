const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim();

export interface ApiError extends Error {
  status?: number;
  /** Seconds until the action may be retried (auth lockouts, OTP throttling, quotas). */
  retryAfterSeconds?: number;
  isQuotaError?: boolean;
  isAuthError?: boolean;
  /** Per-field validation messages from a 400, as [field, message] pairs. */
  fieldErrors?: [string, string][];
}

/** The backend sends fieldErrors as [field, message] pairs; tolerate objects too. */
function readFieldErrors(raw: unknown): [string, string][] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): [string, string] | null => {
      if (Array.isArray(entry) && entry.length >= 2) return [String(entry[0]), String(entry[1])];
      if (entry && typeof entry === 'object') {
        const e = entry as Record<string, unknown>;
        const field = e.field ?? e.name;
        const message = e.message ?? e.defaultMessage;
        if (field && message) return [String(field), String(message)];
      }
      return null;
    })
    .filter((e): e is [string, string] => e !== null);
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

/**
 * @param onResponse optional hook to read response headers (called for successful and failed responses)
 */
export async function apiFetch<T>(endpoint: string, options: RequestInit = {}, onResponse?: (response: Response) => void): Promise<T> {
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
  onResponse?.(response);

  if (!response.ok) {
    let errorMessage = `HTTP Error ${response.status}: ${response.statusText}`;
    let errorTitle: string | undefined;
    let fieldErrors: [string, string][] = [];
    // Read the body once: a failed response.json() consumes it, so a later text() would always fail
    let body = '';
    try {
      body = await response.text();
    } catch {
      // keep the status line as the message
    }
    try {
      const data = JSON.parse(body);
      errorTitle = data?.error;
      fieldErrors = readFieldErrors(data?.fieldErrors);
      if (data?.message) {
        errorMessage = data.message;
      } else if (typeof data === 'string') {
        errorMessage = data;
      }
    } catch {
      // Plain-text bodies are shown as is; HTML pages (proxy errors) are not worth showing
      if (body && !/^\s*</.test(body)) errorMessage = body;
    }

    if (response.status === 401) {
      // Session expired or invalid
      localStorage.removeItem('limitzz_token');
      localStorage.removeItem('limitzz_user');
      window.dispatchEvent(new Event('limitzz_auth_change'));
    }

    // "Invalid input received" alone does not say what to fix; name the rejected fields
    const detail = fieldErrors.map(([, message]) => message).join('; ');
    const error = new Error(detail ? `${cleanMessage(errorMessage)}: ${detail}` : cleanMessage(errorMessage)) as ApiError;
    error.status = response.status;
    error.fieldErrors = fieldErrors;
    error.retryAfterSeconds = readRetryAfter(response, errorMessage);
    // 403 with "Quota Exceeded" means a plan allowance ran out, not a permissions problem
    error.isQuotaError = response.status === 403 && /quota/i.test(errorMessage + ' ' + (errorTitle ?? ''));
    throw error;
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('json')) {
    return (await response.json()) as T;
  }

  // API endpoints answer with JSON or plain text. An HTML page (a proxy error page or the frontend's own
  // index.html) means the request reached the wrong server; handing it on as data would break the views.
  if (contentType.includes('text/html')) {
    const error = new Error(
      `Unexpected HTML response from ${endpoint}. Check that the console points at the Limitzz API.`
    ) as ApiError;
    error.status = response.status;
    throw error;
  }

  return (await response.text()) as unknown as T;
}
