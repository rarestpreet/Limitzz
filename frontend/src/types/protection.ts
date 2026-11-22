import { PolicyTemplate, SensitiveRouteCategory, SignalMode, SignalName } from './policy';

export interface SensitiveRouteEntry {
  category: Exclude<SensitiveRouteCategory, 'NONE'>;
  patterns: string[];
  limit: number;
  windowMs: number;
}

/** GET / PUT /customers/me/protection */
export interface ProtectionSettings {
  /** The account's own modes (unset = global default applies). */
  signalModes: Partial<Record<SignalName, SignalMode>>;
  globalDefaults: Partial<Record<SignalName, SignalMode>>;
  effectiveModes: Record<SignalName, SignalMode>;
  sensitiveRoutes: SensitiveRouteEntry[];
  /** Device fingerprints accepted in /v1/check (opt-in). */
  deviceSignals?: boolean;
  /** /v1/check may create missing policies when the call sends createIfNotExist (MANAGE-scoped key). */
  autoCreatePolicies?: boolean;
  /** The account's template for auto-created policies; null = serverDefaultPolicyTemplate. */
  defaultPolicyTemplate?: PolicyTemplate | null;
  serverDefaultPolicyTemplate?: PolicyTemplate;
}

/** The PUT replaces every setting: send the full set, not only the one being changed. */
export interface UpdateProtectionRequest {
  signalModes: Partial<Record<SignalName, SignalMode>>;
  deviceSignals?: boolean;
  autoCreatePolicies?: boolean;
  defaultPolicyTemplate?: PolicyTemplate | null;
}
