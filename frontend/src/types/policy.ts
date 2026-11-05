export type AlgorithmType = 'TOKEN_BUCKET' | 'ANCHORED_WINDOW';
export type FailMode = 'FAIL_OPEN' | 'FAIL_CLOSED';
export type PolicyStatus = 'ACTIVE' | 'INACTIVE' | 'TERMINATED';

export type KeyComponent = 'USER_ID' | 'IP' | 'ENDPOINT';
export type KeyStrategyType = 'IP' | 'USER_ID' | 'USER' | 'ENDPOINT' | 'CUSTOM' | 'COMPOSITE';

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
}

export interface CreatePolicyRequest {
  name: string;
  endpoint: string;
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
}

export interface UpdatePolicyRequest {
  name: string;
  endpoint: string;
  algorithmType: AlgorithmType;
  algorithmConfig: TokenBucketConfig | AnchoredWindowConfig;
  keyStrategy: KeyStrategyConfig;
  failMode: FailMode;
  status: PolicyStatus;
}

export interface PolicyQuery {
  projectId?: string;
  status?: PolicyStatus;
  algorithmType?: AlgorithmType;
  /** Partial match on endpoint path. */
  endpoint?: string;
}
