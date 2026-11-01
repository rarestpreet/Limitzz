/**
 * Validation for an API key's "allowed IPs" list: comma-separated IPv4 / IPv6 addresses and CIDR blocks.
 * The backend skips entries it can't parse, so a typo would silently block every check; catch it here instead.
 */

function isIPv4(s: string): boolean {
  const parts = s.split('.');
  return parts.length === 4 && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

function isIPv6(s: string): boolean {
  if (!/^[0-9a-fA-F:.]+$/.test(s) || s.split('::').length > 2) return false;

  // Optional embedded IPv4 tail, e.g. ::ffff:192.168.0.1
  let groups = s;
  let tailGroups = 0;
  const lastColon = s.lastIndexOf(':');
  if (s.slice(lastColon + 1).includes('.')) {
    if (!isIPv4(s.slice(lastColon + 1))) return false;
    groups = s.slice(0, lastColon + 1) + '0';
    tailGroups = 1; // IPv4 tail takes 2 groups; one already counted by the '0' placeholder
  }

  const [head, tail] = groups.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const all = [...headParts, ...tailParts];
  if (!all.every(g => /^[0-9a-fA-F]{1,4}$/.test(g))) return false;

  const count = all.length + tailGroups;
  return groups.includes('::') ? count < 8 : count === 8;
}

function isValidEntry(entry: string): boolean {
  const [addr, prefix, ...rest] = entry.split('/');
  if (rest.length > 0) return false;
  if (isIPv4(addr)) return prefix === undefined || (/^\d{1,2}$/.test(prefix) && Number(prefix) <= 32);
  if (isIPv6(addr)) return prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= 128);
  return false;
}

export interface IpListResult {
  /** Cleaned list ("a, b") ready to send, or null when empty (= any IP). */
  value: string | null;
  invalid: string[];
}

export function parseIpList(input: string): IpListResult {
  const entries = input
    .split(/[\s,]+/)
    .map(e => e.trim())
    .filter(Boolean);
  const invalid = entries.filter(e => !isValidEntry(e));
  return { value: entries.length ? Array.from(new Set(entries)).join(', ') : null, invalid };
}

/** Splits a stored list for display. */
export function splitIpList(value?: string | null): string[] {
  return (value ?? '')
    .split(',')
    .map(e => e.trim())
    .filter(Boolean);
}
