import { AlgorithmType, AnchoredWindowConfig, FailMode, Policy, TokenBucketConfig } from '../types/policy';

/** Customer-facing names for limit types. The enum values stay as the API expects them. */
export const LIMIT_TYPE_LABEL: Record<AlgorithmType, string> = {
  TOKEN_BUCKET: 'Rate + burst',
  ANCHORED_WINDOW: 'Fixed window',
};

export const LIMIT_TYPE_HINT: Record<AlgorithmType, string> = {
  TOKEN_BUCKET: 'Allows short bursts, then a steady rate. Good for user-facing APIs.',
  ANCHORED_WINDOW: 'A hard quota that resets on the clock (every minute, hour, day). Good for plans and billing.',
};

export const FAIL_MODE_LABEL: Record<FailMode, string> = {
  FAIL_OPEN: 'Allow if unavailable',
  FAIL_CLOSED: 'Block if unavailable',
};

export function formatDuration(ms: number): string {
  if (!ms || ms < 1000) return `${ms || 0}ms`;
  const s = ms / 1000;
  if (s < 60) return `${+s.toFixed(2)}s`;
  const m = s / 60;
  if (m < 60) return `${+m.toFixed(2)}m`;
  const h = m / 60;
  if (h < 24) return `${+h.toFixed(2)}h`;
  return `${+(h / 24).toFixed(2)}d`;
}

export function summarizeLimit(policy: Pick<Policy, 'algorithmType' | 'algorithmConfig'>): string {
  if (!policy.algorithmConfig) return '-';
  if (policy.algorithmType === 'TOKEN_BUCKET') {
    const c = policy.algorithmConfig as TokenBucketConfig;
    return `${c.refillRate} req / ${formatDuration(c.refillIntervalMs)} · burst ${c.capacity}`;
  }
  const c = policy.algorithmConfig as AnchoredWindowConfig;
  return `${c.limit} req / ${formatDuration(c.windowMs)}`;
}
