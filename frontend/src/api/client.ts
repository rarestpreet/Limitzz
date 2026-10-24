const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim();

export interface ApiError {
  message: string;
  status?: number;
  errors?: Record<string, string>;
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

    const error: any = new Error(errorMessage);
    error.status = response.status;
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
