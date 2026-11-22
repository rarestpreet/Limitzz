package com.project.limiter.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * Thresholds of the platform abuse detectors (limitzz.abuse.*). Whether a detector only watches (SHADOW) or
 * also refuses (ENFORCE) is set by limitzz.protection.signal-defaults.
 */
@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.abuse")
public class AbuseProperties {

    private Watchlist watchlist = new Watchlist();
    private Churn churn = new Churn();
    private Tampering tampering = new Tampering();
    private Signup signup = new Signup();

    @Data
    public static class Watchlist {
        /** How long an entry stays after its last observation. */
        private Duration ttl = Duration.ofHours(24);
        private int maxEntries = 10_000;
    }

    /** New demo guest identities allowed per window before IDENTITY_CHURN. */
    @Data
    public static class Churn {
        private Duration window = Duration.ofHours(1);
        private int maxPerDevice = 5;
        private int maxPerIpRange = 30;
        private int maxPerDeviceSignal = 5;
    }

    /** Forged or malformed tokens allowed per device per window before TOKEN_TAMPERING is enforced. */
    @Data
    public static class Tampering {
        private Duration window = Duration.ofHours(1);
        private int maxPerDevice = 3;
    }

    @Data
    public static class Signup {
        private Duration window = Duration.ofHours(1);
        private int maxPerIpRange = 10;
        private int maxPerDevice = 3;
        private int maxPerDeviceSignal = 3;
        /** Additional disposable domains on top of the bundled list. */
        private List<String> extraDisposableDomains = new ArrayList<>();
        /** Reject domains that cannot receive mail; DNS errors and timeouts never reject. */
        private boolean mxCheck = true;
        private Duration mxTimeout = Duration.ofSeconds(2);
    }
}
