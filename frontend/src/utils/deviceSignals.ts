/**
 * Low-detail client device signals (I9), hashed in the browser before they leave it.
 *
 * Collected only with consent. Deliberately low-entropy: no canvas, WebGL, audio or font probing, nothing that
 * identifies a person on its own; only coarse traits that stay stable when cookies or storage are cleared.
 * The result is "ds1." + SHA-256 hex. It is a hint for abuse detection, never proof of identity: anyone can
 * send a different value.
 */

export interface DeviceSignalOptions {
  /** Must be true; without consent nothing is collected and null is returned. */
  consent: boolean;
}

function coarseScreen(): string {
  const w = Math.round((window.screen?.width ?? 0) / 100) * 100;
  const h = Math.round((window.screen?.height ?? 0) / 100) * 100;
  return `${w}x${h}@${Math.round((window.devicePixelRatio ?? 1) * 4) / 4}`;
}

function traits(): string[] {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; mobile?: boolean } };
  return [
    `tz:${Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''}`,
    `lang:${(nav.languages ?? [nav.language]).slice(0, 2).join(',')}`,
    `screen:${coarseScreen()}`,
    `depth:${window.screen?.colorDepth ?? 0}`,
    `cores:${nav.hardwareConcurrency ?? 0}`,
    `memory:${nav.deviceMemory ?? 0}`,
    `platform:${nav.userAgentData?.platform ?? nav.platform ?? ''}`,
    `mobile:${nav.userAgentData?.mobile ?? /Mobi/i.test(nav.userAgent)}`,
    `touch:${nav.maxTouchPoints ?? 0}`,
  ];
}

async function sha256Hex(value: string): Promise<string | null> {
  // crypto.subtle exists only in secure contexts (HTTPS or localhost)
  if (!window.crypto?.subtle) return null;
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

let cached: Promise<string | null> | null = null;

/** "ds1.<64 hex>" or null (no consent, or no Web Crypto). Computed once per page load. */
export function collectDeviceSignals(options: DeviceSignalOptions): Promise<string | null> {
  if (!options.consent) return Promise.resolve(null);
  if (!cached) {
    cached = sha256Hex(traits().join('|'))
      .then(hex => (hex ? `ds1.${hex}` : null))
      .catch(() => null);
  }
  return cached;
}
