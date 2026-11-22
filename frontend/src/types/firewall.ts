export type OverrideType = 'ALLOW' | 'DENY';
export type OverrideDimension = 'IP' | 'USER_ID' | 'API_KEY' | 'DEVICE';

/** GET /overrides rows. */
export interface TrafficOverride {
  id: string;
  type: OverrideType;
  dimension: OverrideDimension;
  value: string;
  reason?: string | null;
  expiresAt?: string | null;
  active: boolean;
  createdBy: string;
  createdAt: string;
  revokedAt?: string | null;
  revokedBy?: string | null;
}

export interface CreateOverrideRequest {
  type: OverrideType;
  dimension: OverrideDimension;
  /** IP or CIDR, user id, API key prefix, or ds1.<64 hex> device fingerprint */
  value: string;
  reason?: string;
  expiresAt?: string;
}

export type RedZoneDimension = 'IP' | 'USER_ID' | 'DEVICE';
export type RedZoneLevel = 'WATCH' | 'ELEVATED' | 'CRITICAL';

/** GET /red-zones rows. */
export interface RedZone {
  dimension: RedZoneDimension;
  value: string;
  level: RedZoneLevel;
  action: 'OBSERVE' | 'THROTTLE' | 'BLOCK';
  pinned: boolean;
  score: number;
  reasons: Record<string, number>;
  firstSeen?: string;
  lastSeen?: string;
  /** Absent when pinned without expiry. */
  expiresAt?: string;
  bannedUntil?: string;
  banReason?: string;
}

export interface PinRedZoneRequest {
  dimension: RedZoneDimension;
  value: string;
  level: RedZoneLevel;
  reason?: string;
  expiresAt?: string;
}

/** GET /red-zones/history rows. */
export interface RedZoneEvent {
  id: string;
  dimension: RedZoneDimension;
  value: string;
  levelBefore: RedZoneLevel | 'NONE';
  levelAfter: RedZoneLevel | 'NONE';
  reason: string;
  source: 'DETECTOR' | 'OPERATOR';
  actor?: string | null;
  note?: string | null;
  createdAt: string;
}
