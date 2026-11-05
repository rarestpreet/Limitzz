import { KeyComponent, KeyStrategyConfig, KeyStrategyType } from '../types/policy';

export interface KeyStrategyMeta {
  type: 'IP' | 'USER_ID' | 'ENDPOINT' | 'CUSTOM';
  label: string;
  badge: string;
  shortDesc: string;
  hoverOverview: string;
  example: string;
}

export const KEY_STRATEGY_DETAILS: Record<'IP' | 'USER_ID' | 'ENDPOINT' | 'CUSTOM', KeyStrategyMeta> = {
  IP: {
    type: 'IP',
    label: 'Client IP',
    badge: 'Per IP',
    shortDesc: 'Rate limits per client IP origin',
    hoverOverview:
      'Each client IP gets its own limit. Send clientIp with every check. Stops a single host from flooding or brute-forcing you.',
    example: 'clientIp: 192.168.1.100',
  },
  USER_ID: {
    type: 'USER_ID',
    label: 'User ID',
    badge: 'Per user',
    shortDesc: 'Rate limits per authenticated user',
    hoverOverview:
      'Each user gets their own limit, even when their IP changes. Send userId with every check.',
    example: 'userId: usr_98a72b',
  },
  ENDPOINT: {
    type: 'ENDPOINT',
    label: 'Endpoint',
    badge: 'Shared',
    shortDesc: 'Generic limit on API route',
    hoverOverview:
      'One shared limit for the whole route, across every caller. Useful to protect a fragile downstream.',
    example: 'endpoint: /api/v1/checkout',
  },
  CUSTOM: {
    type: 'CUSTOM',
    label: 'Combined',
    badge: 'Combined',
    shortDesc: 'Per unique combination of fields',
    hoverOverview:
      'Combine fields, e.g. user + IP, so each unique combination gets its own limit.',
    example: 'userId + clientIp',
  },
};

export interface CompositeFieldMeta {
  key: KeyComponent;
  label: string;
  attribute: string;
  description: string;
}

export const COMPOSITE_FIELD_OPTIONS: CompositeFieldMeta[] = [
  {
    key: 'USER_ID',
    label: 'User ID',
    attribute: 'userId',
    description: 'Unique and constant identifier for the authenticated user/account.',
  },
  {
    key: 'IP',
    label: 'Client IP',
    attribute: 'clientIp',
    description: 'Remote IP address of client origin.',
  },
  {
    key: 'ENDPOINT',
    label: 'API Endpoint',
    attribute: 'endpoint',
    description: 'API route name / path for route-specific scoping.',
  },
];

const TYPE_ALIASES: Record<string, KeyStrategyType> = {
  IP: 'IP',
  USER: 'USER_ID',
  USER_ID: 'USER_ID',
  ENDPOINT: 'ENDPOINT',
  API_NAME: 'ENDPOINT',
  COMPOSITE: 'CUSTOM',
  CUSTOM: 'CUSTOM',
};

const FIELD_ALIASES: Record<string, KeyComponent> = {
  USER: 'USER_ID',
  USER_ID: 'USER_ID',
  IP: 'IP',
  ENDPOINT: 'ENDPOINT',
  API_NAME: 'ENDPOINT',
};

/**
 * Maps the backend's canonical key strategy names (USER, COMPOSITE, fields such as USER) onto the names
 * the console uses (USER_ID, CUSTOM). The backend accepts both, so normalised values can be sent back as-is.
 * Unknown or missing values come back as null.
 */
export function normalizeKeyStrategy(config?: Partial<KeyStrategyConfig> | null): KeyStrategyConfig | null {
  if (!config || typeof config !== 'object') return null;
  const type = TYPE_ALIASES[String(config.type ?? '').toUpperCase()];
  if (!type) return null;
  if (type !== 'CUSTOM') return { type };

  const raw = [...(Array.isArray(config.fields) ? config.fields : []), ...(Array.isArray(config.custom) ? config.custom : [])];
  const fields = Array.from(new Set(raw.map(f => FIELD_ALIASES[String(f).toUpperCase()]).filter(Boolean))) as KeyComponent[];
  return { type, fields };
}

export function formatKeyStrategyLabel(config?: KeyStrategyConfig | null): string {
  const normalized = normalizeKeyStrategy(config);
  if (!normalized) return 'UNKNOWN';
  if (normalized.type === 'CUSTOM') {
    return normalized.fields && normalized.fields.length > 0
      ? `CUSTOM (${normalized.fields.join(' + ')})`
      : 'CUSTOM (Composite)';
  }
  return normalized.type;
}
