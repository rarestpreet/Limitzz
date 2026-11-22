import { apiFetch } from './client';
import { DecisionResult, GatewayCheckRequest, TestRateLimitRequest, TrialRateLimitRequest } from '../types/gateway';
import { Policy } from '../types/policy';
import { normalizePolicy } from './policies';
import { collectDeviceSignals } from '../utils/deviceSignals';

const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim();

const GUEST_TOKEN_KEY = 'limitzz_guest_token';

/**
 * The demo guest identity is issued by the server as a signed token, kept both in an HttpOnly cookie and
 * here (sent back as X-Guest-Token), so losing one copy is recovered from the other.
 */
async function guestHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  try {
    const token = localStorage.getItem(GUEST_TOKEN_KEY);
    if (token) headers['X-Guest-Token'] = token;
  } catch {
    // Storage unavailable: the cookie copy still identifies the guest
  }
  // The demo is a free service the visitor asks for; the hashed, low-detail device summary only protects
  // its free checks from abuse (disclosed next to the demo)
  const signal = await collectDeviceSignals({ consent: true });
  if (signal) headers['X-Device-Signals'] = signal;
  return headers;
}

function storeGuestToken(response: Response) {
  const token = response.headers.get('X-Guest-Token');
  if (!token) return;
  try {
    localStorage.setItem(GUEST_TOKEN_KEY, token);
  } catch {
    // Storage unavailable: the cookie copy still identifies the guest
  }
}

/** Legacy browser-generated id, now only sent as the optional sign-up fingerprint (the server ignores it for limits). */
export function getGuestId(): string {
  let guestId = localStorage.getItem('limitzz_guest_id');
  if (!guestId) {
    guestId = 'guest_' + Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
    localStorage.setItem('limitzz_guest_id', guestId);
  }
  return guestId;
}

export async function fetchDemoPolicies(): Promise<Policy[]> {
  const policies = await apiFetch<Policy[]>(
    '/test/rate-limit/policies',
    { credentials: 'include', headers: await guestHeaders() },
    storeGuestToken
  );
  return Array.isArray(policies) ? policies.map(normalizePolicy) : [];
}

export async function checkRateLimit(apiKey: string, payload: GatewayCheckRequest): Promise<DecisionResult> {
  const start = performance.now();
  const response = await fetch(`${API_BASE}/v1/check`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  const latencyMs = Math.round((performance.now() - start) * 100) / 100;
  const data = await response.json();

  const remaining = response.headers.get('X-RateLimit-Remaining');
  const limit = response.headers.get('X-RateLimit-Limit');
  const reset = response.headers.get('X-RateLimit-Reset');
  const retryAfter = response.headers.get('Retry-After');

  return {
    decision: data.decision || (response.status === 429 ? 'REJECT' : 'ALLOW'),
    remaining: remaining ? parseInt(remaining, 10) : data.remaining ?? 0,
    limit: limit ? parseInt(limit, 10) : undefined,
    resetSeconds: reset ? parseInt(reset, 10) : undefined,
    retryAfterSeconds: retryAfter ? parseInt(retryAfter, 10) : undefined,
    latencyMs,
    timestamp: new Date().toISOString(),
    endpoint: payload.endpoint,
    decisionId: typeof data.decisionId === 'string' ? data.decisionId : undefined,
    reasons: Array.isArray(data.reasons) ? data.reasons : undefined,
  };
}

export async function testRateLimitDirect(payload: TestRateLimitRequest): Promise<DecisionResult> {
  const start = performance.now();
  try {
    let guestQuotaRemaining: number | undefined;
    const data = await apiFetch<any>(
      '/test/rate-limit/check',
      {
        method: 'POST',
        credentials: 'include',
        headers: await guestHeaders(),
        body: JSON.stringify(payload),
      },
      response => {
        storeGuestToken(response);
        const left = response.headers.get('X-Guest-Quota-Remaining');
        if (left !== null && /^\d+$/.test(left)) guestQuotaRemaining = parseInt(left, 10);
      }
    );

    const isAllowed = Boolean(data?.allowed);

    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      decision: isAllowed ? 'ALLOW' : 'DENY',
      remaining: data.remainingTokens ?? data.remaining ?? 0,
      resetSeconds: data.resetInSeconds,
      retryAfterSeconds: data.retryAfterSeconds,
      latencyMs,
      timestamp: new Date().toISOString(),
      bucketKey: payload.bucketKey,
      guestQuotaRemaining,
    };
  } catch (err: any) {
    // Plan allowance used up: surface it instead of rendering it as a blocked request
    if (err?.isQuotaError) throw err;
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    const message: string = typeof err?.message === 'string' ? err.message : '';
    // 429 from abuse protection (new visitor sessions, invalid tokens) or 503 while guest traffic is shed:
    // show the server's message and wait time; a plain policy 429 stays "limit reached"
    const special = err?.status === 503 || (err?.status === 429 && message !== '' && !/^rate limit exceeded/i.test(message));
    return {
      decision: 'DENY',
      remaining: 0,
      latencyMs,
      timestamp: new Date().toISOString(),
      bucketKey: payload.bucketKey,
      retryAfterSeconds: err?.retryAfterSeconds,
      notice: special ? message : undefined,
      busy: err?.status === 503,
    };
  }
}

export async function trialRateLimitCheck(
  payload: TrialRateLimitRequest,
  auth: { apiKey?: string; token?: string } = {}
): Promise<DecisionResult> {
  const start = performance.now();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (auth.apiKey) {
    headers['X-API-Key'] = auth.apiKey.trim();
  }
  if (auth.token) {
    headers['Authorization'] = `Bearer ${auth.token.trim()}`;
  } else if (!auth.apiKey) {
    const savedToken = localStorage.getItem('limitzz_token');
    if (savedToken) {
      headers['Authorization'] = `Bearer ${savedToken}`;
    }
  }

  const response = await fetch(`${API_BASE}/v1/trial/check`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const latencyMs = Math.round((performance.now() - start) * 100) / 100;
  const remaining = response.headers.get('X-RateLimit-Remaining');
  const limit = response.headers.get('X-RateLimit-Limit');
  const reset = response.headers.get('X-RateLimit-Reset');
  const retryAfter = response.headers.get('Retry-After');

  let data: any = {};
  try {
    data = await response.json();
  } catch {
    // ignore
  }

  // 401: missing/invalid key, shown as the "key required" popup
  if (response.status === 401) {
    const error: any = new Error(data.message || 'Trial check requires authentication: provide a valid API key or session.');
    error.status = response.status;
    error.isAuthError = true;
    throw error;
  }

  // 403: the key's plan quota is used up (Retry-After is set for the daily quota)
  if (response.status === 403) {
    const error: any = new Error(data.message || 'This API key has used up its quota.');
    error.status = response.status;
    error.isQuotaError = true;
    throw error;
  }

  if (!response.ok && response.status !== 429) {
    const wait = response.status === 503 && retryAfter ? ` Retry in ${retryAfter} s.` : '';
    throw new Error((data.message || `HTTP ${response.status}: ${response.statusText}`) + wait);
  }

  const isAllowed = Boolean(data?.allowed ?? data?.data?.allowed);

  return {
    decision: isAllowed ? 'ALLOW' : 'DENY',
    remaining: remaining ? parseInt(remaining, 10) : (data.remaining ?? 0),
    limit: limit ? parseInt(limit, 10) : undefined,
    resetSeconds: reset ? parseInt(reset, 10) : undefined,
    retryAfterSeconds: retryAfter ? parseInt(retryAfter, 10) : undefined,
    latencyMs,
    timestamp: new Date().toISOString(),
    bucketKey: payload.bucketKey,
    decisionId: typeof data.decisionId === 'string' ? data.decisionId : undefined,
    reasons: Array.isArray(data.reasons) ? data.reasons : undefined,
  };
}

export async function fetchHealth(): Promise<any> {
  return apiFetch<any>('/actuator/health');
}
