package com.project.limiter.utils;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;

/**
 * Pseudonymises end-user identifiers (customer-supplied userId, end-user IP) before they reach logs.
 * Values are HMAC-SHA256 hashed with a secret and shortened, so the same value maps to the same token
 * (useful for correlating lines) without the raw value being stored.
 *
 * The secret comes from LIMITZZ_LOG_HASH_SECRET; when unset, a random per-process secret is used, so
 * tokens only correlate within one run. Plain hashing is not enough: IPv4 addresses can be brute-forced.
 */
public final class LogSanitizer {

    private static final String ALGORITHM = "HmacSHA256";
    private static final byte[] SECRET = loadSecret();
    private static final ThreadLocal<Mac> MAC = ThreadLocal.withInitial(LogSanitizer::newMac);

    private LogSanitizer() {
    }

    /** Short pseudonymous token for a value, "-" for null or blank. */
    public static String pseudonymize(String value) {
        if (value == null || value.isBlank()) {
            return "-";
        }
        byte[] digest = MAC.get().doFinal(value.trim().getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest, 0, 6);
    }

    private static byte[] loadSecret() {
        String configured = System.getenv("LIMITZZ_LOG_HASH_SECRET");
        if (configured != null && !configured.isBlank()) {
            return configured.getBytes(StandardCharsets.UTF_8);
        }
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        return random;
    }

    private static Mac newMac() {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(new SecretKeySpec(SECRET, ALGORITHM));
            return mac;
        } catch (Exception ex) {
            throw new IllegalStateException("HmacSHA256 unavailable", ex);
        }
    }
}
