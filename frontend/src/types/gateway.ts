export interface TestRateLimitRequest {
  policyId?: string;
  projectId?: string;
  endpoint?: string;
  userId?: string;
  clientIp?: string;
  bucketKey?: string;
  failMode?: 'FAIL_CLOSED' | 'FAIL_OPEN';
  customHeaders?: Record<string, string>;
}

export interface TrialRateLimitRequest {
  policyId?: string;
  projectId?: string;
  endpoint?: string;
  userId?: string;
  clientIp?: string;
  bucketKey?: string;
  failMode?: 'FAIL_CLOSED' | 'FAIL_OPEN';
  customHeaders?: Record<string, string>;
}

export interface DecisionResult {
  decision: 'ALLOW' | 'DENY' | 'REJECT';
  remaining: number;
  limit?: number;
  resetSeconds?: number;
  retryAfterSeconds?: number;
  latencyMs?: number;
  timestamp: string;
  endpoint?: string;
  bucketKey?: string;
  /** Identifier of the decision (quote it in support requests). */
  decisionId?: string;
  /** Reason codes; empty for a normal allow. */
  reasons?: string[];
  /** Demo only: free checks this visitor has left (guest and device budgets). */
  guestQuotaRemaining?: number;
}

export interface GatewayCheckRequest {
  endpoint: string;
  projectId?: string;
  clientIp?: string;
  userId?: string;
  customHeaders?: Record<string, string>;
}
