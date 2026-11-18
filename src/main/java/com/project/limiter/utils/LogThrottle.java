package com.project.limiter.utils;

import java.util.concurrent.ConcurrentHashMap;

/**
 * Lets a repeated log event through at most once per interval per key, so a flood of identical
 * rejections (an attacker hammering one key, Redis down for a minute) produces a handful of lines
 * instead of one per request. Memory is bounded: the table is cleared when it grows too large.
 */
public final class LogThrottle {

    private static final int MAX_KEYS = 20_000;
    private static final ConcurrentHashMap<String, Long> LAST_LOGGED = new ConcurrentHashMap<>();

    private LogThrottle() {
    }

    /** True when this key has not been logged within the last {@code intervalMs} milliseconds. */
    public static boolean shouldLog(String key, long intervalMs) {
        long now = System.currentTimeMillis();
        if (LAST_LOGGED.size() >= MAX_KEYS) {
            LAST_LOGGED.clear();
        }
        boolean[] allowed = {false};
        LAST_LOGGED.compute(key, (k, last) -> {
            if (last == null || now - last >= intervalMs) {
                allowed[0] = true;
                return now;
            }
            return last;
        });
        return allowed[0];
    }
}
