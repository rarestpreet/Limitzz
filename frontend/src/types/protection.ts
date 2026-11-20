import { SensitiveRouteCategory, SignalMode, SignalName } from './policy';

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
}

export interface UpdateProtectionRequest {
  signalModes: Partial<Record<SignalName, SignalMode>>;
}
