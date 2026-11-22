package com.project.limiter.firewall;

import com.project.limiter.model.enums.RedZoneDimension;

/**
 * One end-user dimension of a request (IP, user id or opted-in device fingerprint) that bans and red zones
 * attach to. Values are the tenant's own identifiers, capped in length so keys stay bounded.
 */
public record Subject(RedZoneDimension dimension, String value) {

    private static final int MAX_VALUE_LENGTH = 255;

    public static Subject of(RedZoneDimension dimension, String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (value.length() > MAX_VALUE_LENGTH) {
            value = value.substring(0, MAX_VALUE_LENGTH);
        }
        return new Subject(dimension, value);
    }

    /** dimension:value, the suffix shared by every per-subject key. */
    public String id() {
        return dimension.name() + ":" + value;
    }
}
