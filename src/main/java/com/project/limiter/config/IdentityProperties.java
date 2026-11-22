package com.project.limiter.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

/**
 * Identity and anti-abuse settings (limitzz.identity.*): server-side request fingerprints, the signed guest
 * token that replaces the browser-generated guest id, and registration limits per device.
 *
 * Secrets left blank fall back to a random per-process value, which is safe but means fingerprints and guest
 * tokens change on every restart. Set them in production.
 */
@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.identity")
public class IdentityProperties {

    /** HMAC secret for request fingerprints and device keys. */
    private String fingerprintSecret = "";

    private GuestToken guestToken = new GuestToken();

    /**
     * Guest demo budget per device (IP range + request fingerprint) as a multiple of the per-guest quota.
     * 1.0 means clearing cookies never adds checks; raise it if many visitors share one network and browser build.
     */
    private double guestDeviceQuotaFactor = 1.0;

    private Registration registration = new Registration();

    /**
     * JA4 / JA3 TLS fingerprints (I8), read from X-JA4 / X-JA3. Enable only when the TLS-terminating edge sets
     * these headers itself and strips client-supplied values (nginx/limitzz.conf clears them), because the backend
     * cannot tell an edge-set header from a forged one.
     */
    private boolean tlsFingerprintEnabled = false;

    @Data
    public static class GuestToken {
        private String secret = "";
        /** Previous secret, still accepted for verification while rotating keys. */
        private String previousSecret = "";
        private Duration ttl = Duration.ofDays(30);
        /** Tokens older than this are re-signed (same guest, new issue time). */
        private Duration rotateAfter = Duration.ofDays(7);
        private String cookieName = "lz_gid";
        /** Lax for a same-site console; None (with secure=true) when the console is served from another site. */
        private String cookieSameSite = "Lax";
        private boolean cookieSecure = false;
    }

    @Data
    public static class Registration {
        /** Accounts that may be registered from one device (IP range + request fingerprint) within the window. */
        private int maxPerDevice = 3;
        private Duration window = Duration.ofDays(30);
    }
}
