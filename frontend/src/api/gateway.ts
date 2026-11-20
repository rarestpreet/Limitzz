import { apiFetch } from './client';
import { DecisionResult, GatewayCheckRequest, TestRateLimitRequest, TrialRateLimitRequest } from '../types/gateway';
import { Policy } from '../types/policy';
import { normalizePolicy } from './policies';

const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim();

export function getGuestId(): string {
  let guestId = localStorage.getItem('limitzz_guest_id');
  if (!guestId) {
    guestId = 'guest_' + Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
    localStorage.setItem('limitzz_guest_id', guestId);
  }
  return guestId;
}

export async function fetchDemoPolicies(): Promise<Policy[]> {
  const policies = await apiFetch<Policy[]>('/test/rate-limit/policies');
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
    const data = await apiFetch<any>('/test/rate-limit/check', {
      method: 'POST',
      headers: {
        'X-Guest-ID': getGuestId(),
      },
      body: JSON.stringify(payload),
    });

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
    };
  } catch (err: any) {
    // Plan allowance used up: surface it instead of rendering it as a blocked request
    if (err?.isQuotaError) throw err;
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      decision: 'DENY',
      remaining: 0,
      latencyMs,
      timestamp: new Date().toISOString(),
      bucketKey: payload.bucketKey,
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
    'X-Guest-ID': getGuestId(),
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
    throw new Error(data.message || `HTTP ${response.status}: ${response.statusText}`);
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
