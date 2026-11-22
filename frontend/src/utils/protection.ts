import { SensitiveRouteCategory, SignalMode, SignalName } from '../types/policy';
import { formatDuration } from './policyFormat';

export const SENSITIVE_CATEGORY_LABEL: Record<SensitiveRouteCategory, string> = {
  AUTH_LOGIN: 'Login',
  AUTH_OTP: 'One-time codes',
  AUTH_SIGNUP: 'Sign-up',
  PASSWORD_RESET: 'Password reset',
  SEARCH: 'Search',
  CHECKOUT: 'Checkout & payments',
  NONE: 'Not sensitive',
};

/** Categories a policy can be pinned to (NONE is the separate opt-out choice). */
export const SENSITIVE_CATEGORIES: Exclude<SensitiveRouteCategory, 'NONE'>[] = [
  'AUTH_LOGIN',
  'AUTH_OTP',
  'AUTH_SIGNUP',
  'PASSWORD_RESET',
  'SEARCH',
  'CHECKOUT',
];

export const SIGNAL_MODE_LABEL: Record<SignalMode, string> = {
  OFF: 'Off',
  SHADOW: 'Shadow',
  ENFORCE: 'Enforce',
};

export const SIGNAL_MODE_HINT: Record<SignalMode, string> = {
  OFF: 'Not checked.',
  SHADOW: 'Checked and recorded, never blocks. Use it to see what would be refused.',
  ENFORCE: 'Requests over the allowance get a 429 with Retry-After.',
};

export const SIGNAL_MODE_TONE: Record<SignalMode, string> = {
  OFF: 'text-[#8f8a85]',
  SHADOW: 'text-[#ff5a36]',
  ENFORCE: 'text-[#4edea3]',
};

/** Adaptive detectors an account or policy can switch between Off, Shadow and Enforce. */
export const DETECTOR_SIGNALS: { signal: Exclude<SignalName, 'SENSITIVE_ROUTE_GUARD'>; label: string; hint: string }[] = [
  {
    signal: 'TRAFFIC_ANOMALY',
    label: 'Traffic anomaly',
    hint: 'Learns each route’s usual traffic and halves its limits while traffic is far above normal.',
  },
  {
    signal: 'TEMPORARY_BAN',
    label: 'Temporary bans',
    hint: 'Bans callers that keep sending requests after a 429, for longer on every repeat.',
  },
  {
    signal: 'CREDENTIAL_STUFFING',
    label: 'Credential stuffing',
    hint: 'Many usernames failing to log in from one caller. Needs login outcomes sent to /v1/feedback.',
  },
  {
    signal: 'ENUMERATION',
    label: 'Enumeration',
    hint: 'Walking IDs, scanning paths or mostly 404s. Needs path in /v1/check and status codes in /v1/feedback.',
  },
  {
    signal: 'RED_ZONE',
    label: 'Red zones',
    hint: 'Callers with repeated findings: elevated zones get half the limit, critical zones are blocked.',
  },
];

export function formatGuard(limit: number, windowMs: number): string {
  return `${limit} per ${formatDuration(windowMs)}`;
}

/** What each reason code returned by /v1/check means, for the console and docs. Unknown codes are shown as-is. */
export const REASON_DESCRIPTION: Record<string, string> = {
  RATE_LIMIT_EXCEEDED: 'The policy limit for this caller is used up.',
  SENSITIVE_ROUTE_GUARD: 'The stricter guard for a sensitive route refused the caller.',
  QUOTA_DAILY_EXCEEDED: 'The API key used its daily checks.',
  QUOTA_LIFETIME_EXCEEDED: 'The API key used its lifetime checks.',
  API_KEY_MISSING: 'No X-API-Key header was sent.',
  API_KEY_INVALID: 'The API key is unknown, revoked, inactive or expired.',
  CALLER_IP_NOT_ALLOWED: 'Your server IP is not in the key’s allowed server IPs.',
  INVALID_REQUEST: 'The request body is invalid.',
  POLICY_NOT_FOUND: 'No active policy matches the endpoint.',
  POLICY_AMBIGUOUS: 'Several projects define the endpoint; send projectId.',
  SERVICE_DEGRADED_FAIL_OPEN: 'Limitzz was briefly unavailable; the policy let the request through.',
  SERVICE_UNAVAILABLE_FAIL_CLOSED: 'Limitzz was briefly unavailable; the policy blocked the request.',
  INTERNAL_ERROR: 'Unexpected error; retry, and quote the decision ID if it persists.',
  OVERRIDE_DENY: 'A block override in your account matched this end user, user id or key.',
  OVERRIDE_ALLOW: 'An allow override matched: limits and protection were skipped (plan checks still count).',
  POLICY_CREATED: 'The policy did not exist and was created from your template; the request was decided under it.',
  POLICY_LIMIT_REACHED: 'Your account reached its limit of policies or projects, so nothing was created.',
  POLICY_CREATION_THROTTLED: 'Too many policies were created automatically in the last minute. Send route templates, not raw paths.',
  API_KEY_SCOPE: 'This API key lacks the permission for that action (Manage is needed to create policies).',
  TRAFFIC_ANOMALY: 'Traffic on this route is far above its usual level; limits are tightened while it lasts.',
  TEMPORARY_BAN: 'This caller kept sending requests after being refused and is banned for a while.',
  CREDENTIAL_STUFFING: 'Many usernames are failing to log in from this caller.',
  ENUMERATION_SUSPECTED: 'This caller is walking IDs, scanning paths or getting mostly 404s.',
  RED_ZONE: 'This caller is in a red zone: limits are reduced (elevated) or requests are blocked (critical).',
  LOAD_SHED: 'Limitzz is overloaded and answered from your policy’s fail mode without checking.',
};

export function describeReason(code: string): string {
  return REASON_DESCRIPTION[code] ?? 'Reason code added after this console version.';
}

/**
 * Mirrors the backend's detection: patterns are matched against the lower-cased endpoint without query
 * string or trailing slash, categories in registry order. Used only to preview "auto-detect" in forms;
 * the backend's answer (policy.sensitiveCategory) is authoritative.
 */
export function detectSensitiveCategory(
  endpoint: string,
  registry: { category: Exclude<SensitiveRouteCategory, 'NONE'>; patterns: string[] }[] | undefined
): Exclude<SensitiveRouteCategory, 'NONE'> | null {
  if (!endpoint || !registry) return null;
  let path = endpoint.trim().toLowerCase().split('?')[0];
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  for (const entry of registry) {
    for (const pattern of entry.patterns) {
      try {
        if (new RegExp(pattern).test(path)) return entry.category;
      } catch {
        // A pattern JavaScript cannot compile is skipped; the backend still applies it
      }
    }
  }
  return null;
}

/** True when the protection object carries no settings, so it can be left out of a request. */
export function isEmptyProtection(p: { sensitiveCategory?: unknown; guard?: unknown; signalModes?: Record<string, unknown> } | null | undefined): boolean {
  return !p || (!p.sensitiveCategory && !p.guard && Object.keys(p.signalModes ?? {}).length === 0);
}
