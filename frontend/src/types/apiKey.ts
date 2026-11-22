export type ApiKeyStatus = 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
/** CHECK: every key. MANAGE: also projects and policies (SDK management, createIfNotExist). */
export type ApiKeyScope = 'CHECK' | 'MANAGE';

export interface ApiKey {
  id: string;
  name: string;
  keyPrefix?: string;
  prefix?: string;
  usage?: number;
  usageCount?: number;
  status: ApiKeyStatus;
  expiresAt?: string | null;
  /** True once expiresAt has passed; expired keys can never be reactivated. */
  isExpired?: boolean;
  /** Comma-separated IPs / CIDR blocks the key will answer for; null or blank = any IP. */
  allowedIps?: string | null;
  scopes?: ApiKeyScope[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateApiKeyRequest {
  name: string;
  /** ISO-8601 instant in the future, or null for a key that never expires. */
  expiresAt?: string | null;
  allowedIps?: string | null;
  /** CHECK is always included. */
  scopes?: ApiKeyScope[];
}

/** PUT /api-keys/{id}: replaces name and allowedIps (null or empty = any IP); scopes omitted = unchanged. */
export interface UpdateApiKeyRequest {
  name: string;
  allowedIps: string | null;
  scopes?: ApiKeyScope[];
}

export interface ApiKeyQuery {
  status?: ApiKeyStatus;
  /** Partial match on name or prefix. */
  search?: string;
}

export interface ApiKeyCreatedResponse {
  id?: string;
  name: string;
  rawKey: string;
  keyPrefix?: string;
  prefix?: string;
  expiresAt?: string | null;
  allowedIps?: string | null;
  scopes?: ApiKeyScope[];
  createdAt?: string;
}
