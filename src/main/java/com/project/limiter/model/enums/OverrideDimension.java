package com.project.limiter.model.enums;

/**
 * What an override matches in a /v1/check request:
 * IP = the end user's clientIp (single address or CIDR), USER_ID = the userId, API_KEY = the key prefix used,
 * DEVICE = the client device fingerprint (only for accounts that opted in to device signals).
 */
public enum OverrideDimension {
    IP,
    USER_ID,
    API_KEY,
    DEVICE
}
