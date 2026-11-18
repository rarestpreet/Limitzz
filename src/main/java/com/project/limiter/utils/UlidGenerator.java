package com.project.limiter.utils;

import java.security.SecureRandom;

/**
 * Generates ULIDs: 26-character, time-ordered, URL-safe identifiers (48-bit millisecond timestamp
 * followed by 80 random bits, Crockford base32). Sortable by creation time, unique without coordination.
 */
public final class UlidGenerator {

    private static final char[] ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ".toCharArray();
    private static final SecureRandom RANDOM = new SecureRandom();

    private UlidGenerator() {
    }

    public static String next() {
        return encode(System.currentTimeMillis(), RANDOM.nextLong(), RANDOM.nextInt(1 << 16));
    }

    static String encode(long timestampMs, long randomHigh64, int randomLow16) {
        char[] out = new char[26];
        // 48-bit timestamp -> 10 characters (50 bits, top 2 bits zero)
        long time = timestampMs & 0xFFFFFFFFFFFFL;
        for (int i = 9; i >= 0; i--) {
            out[i] = ALPHABET[(int) (time & 31)];
            time >>>= 5;
        }
        // 80 random bits -> 16 characters: 64 bits from randomHigh64, 16 bits from randomLow16
        long high = randomHigh64;
        long low = randomLow16 & 0xFFFFL;
        for (int i = 25; i >= 10; i--) {
            out[i] = ALPHABET[(int) (low & 31)];
            low = (low >>> 5) | ((high & 31) << 11);
            high >>>= 5;
        }
        return new String(out);
    }
}
