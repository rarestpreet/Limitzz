export type ApiKeyStatus = 'ACTIVE' | 'INACTIVE' | 'TERMINATED';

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
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateApiKeyRequest {
  name: string;
  /** ISO-8601 instant in the future, or null for a key that never expires. */
  expiresAt?: string | null;
  allowedIps?: string | null;
}

/** PUT /api-keys/{id}: replaces both fields; null or empty allowedIps means any IP. */
export interface UpdateApiKeyRequest {
  name: string;
  allowedIps: string | null;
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
  createdAt?: string;
}
