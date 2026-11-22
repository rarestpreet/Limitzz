package com.project.limiter.model.enums;

/** What a watchlist entry refers to. Values are pseudonymous (HMAC) except IP ranges and email domains. */
public enum WatchSubjectType {
    /** Device key: IP range + server-side request fingerprint (HMAC). */
    DEVICE,
    /** IPv4 /24 or IPv6 /48 range. */
    IP_RANGE,
    /** Hashed client device signals from the browser collector (I9). */
    DEVICE_SIGNAL,
    /** Demo guest id (from the signed guest token). */
    GUEST,
    /** Email domain used at sign-up. */
    EMAIL_DOMAIN
}
