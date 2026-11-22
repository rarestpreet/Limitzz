import { OverrideDimension, RedZoneLevel } from '../types/firewall';

export const OVERRIDE_DIMENSION_LABEL: Record<OverrideDimension, string> = {
  IP: 'End-user IP or range',
  USER_ID: 'User id',
  API_KEY: 'API key',
  DEVICE: 'Device',
};

export const ZONE_LEVEL_LABEL: Record<RedZoneLevel, string> = {
  WATCH: 'Watch',
  ELEVATED: 'Elevated',
  CRITICAL: 'Critical',
};

export const ZONE_LEVEL_TONE: Record<RedZoneLevel | 'NONE', string> = {
  NONE: 'text-[#77716c]',
  WATCH: 'text-[#c9c4bd]',
  ELEVATED: 'text-[#ff5a36]',
  CRITICAL: 'text-[#f43f5e]',
};

export const ZONE_ACTION_LABEL: Record<string, string> = {
  OBSERVE: 'Observe',
  THROTTLE: 'Throttle (half limit)',
  BLOCK: 'Block',
};

/** Expiry presets for override and pin forms; null = never. */
export const EXPIRY_PRESETS: { label: string; ms: number | null }[] = [
  { label: '1 hour', ms: 3_600_000 },
  { label: '24 hours', ms: 86_400_000 },
  { label: '7 days', ms: 604_800_000 },
  { label: 'Never', ms: null },
];

export function formatWhen(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** ISO instant for a preset, or for a custom datetime-local value. */
export function expiryToIso(presetMs: number | null | 'custom', custom: string): string | undefined {
  if (presetMs === 'custom') return custom ? new Date(custom).toISOString() : undefined;
  return presetMs === null ? undefined : new Date(Date.now() + presetMs).toISOString();
}
