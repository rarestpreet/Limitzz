export type AlgorithmType = 'TOKEN_BUCKET' | 'ANCHORED_WINDOW';
export type FailMode = 'FAIL_OPEN' | 'FAIL_CLOSED';
export type PolicyStatus = 'ACTIVE' | 'INACTIVE' | 'TERMINATED';

export type KeyComponent = 'USER_ID' | 'IP' | 'ENDPOINT';
export type KeyStrategyType = 'IP' | 'USER_ID' | 'USER' | 'ENDPOINT' | 'CUSTOM' | 'COMPOSITE';

export type SensitiveRouteCategory = 'AUTH_LOGIN' | 'AUTH_OTP' | 'AUTH_SIGNUP' | 'PASSWORD_RESET' | 'SEARCH' | 'CHECKOUT' | 'NONE';
export type SignalMode = 'OFF' | 'SHADOW' | 'ENFORCE';
/** Account- and policy-level signals (platform signals such as LOAD_SHED are set by Limitzz only). */
export type SignalName =
  | 'SENSITIVE_ROUTE_GUARD'
  | 'TRAFFIC_ANOMALY'
  | 'TEMPORARY_BAN'
  | 'CREDENTIAL_STUFFING'
  | 'ENUMERATION'
  | 'RED_ZONE';

/** Per-caller fixed-window allowance of the sensitive-route guard. */
export interface GuardLimit {
  limit: number;
  windowMs: number;
}

/**
 * Optional per-policy protection settings. sensitiveCategory: omitted = detect from the endpoint,
 * NONE = opt out. guard: overrides the category default. signalModes: overrides tenant / global modes.
 */
export interface PolicyProtection {
  sensitiveCategory?: SensitiveRouteCategory | null;
  guard?: GuardLimit | null;
  signalModes?: Partial<Record<SignalName, SignalMode>>;
}

export interface TokenBucketConfig {
  capacity: number;
  refillRate: number;
  refillIntervalMs: number;
  /** Required by the backend (> 0); how long an idle bucket is kept. */
  ttlMs: number;
}

export interface AnchoredWindowConfig {
  limit: number;
  windowMs: number;
}

export interface KeyStrategyConfig {
  type: KeyStrategyType;
  fields?: KeyComponent[] | string[];
  custom?: KeyComponent[] | string[];
  strategies?: KeyStrategyConfig[];
  headerName?: string;
}

export interface Policy {
  id: string;
  projectId: string;
  name: string;
  endpoint: string;
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
  status: PolicyStatus;
  createdAt: string;
  updatedAt?: string;
  /** Stored protection settings (null = defaults). */
  protection?: PolicyProtection | null;
  /** Effective sensitive-route category (explicit or detected), null when not sensitive. */
  sensitiveCategory?: SensitiveRouteCategory | null;
  /** User email, or key:<prefix> when created with an API key. */
  createdBy?: string | null;
  /** CONSOLE, API (management key) or AUTO (created by /v1/check with createIfNotExist). */
  createdVia?: 'CONSOLE' | 'API' | 'AUTO';
}

/** Settings for policies created by /v1/check with createIfNotExist. */
export interface PolicyTemplate {
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
}

export interface CreatePolicyRequest {
  name: string;
  endpoint: string;
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
  protection?: PolicyProtection;
}

export interface UpdatePolicyRequest {
  name: string;
  endpoint: string;
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
  status: PolicyStatus;
  /** Omitted = keep the current settings; {} = reset to defaults. */
  protection?: PolicyProtection;
}

export interface PolicyQuery {
  projectId?: string;
  status?: PolicyStatus;
  algorithmType?: AlgorithmType;
  /** Partial match on endpoint path. */
  endpoint?: string;
}
