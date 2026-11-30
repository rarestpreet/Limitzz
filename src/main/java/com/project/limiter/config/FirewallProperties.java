package com.project.limiter.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

/**
 * Thresholds of the adaptive protection on /v1/check (limitzz.firewall.*): baselines and anomaly flags (A1, A2),
 * auto-tighten and temporary bans (A3), feedback-driven detectors (A4-A6), red zones (A7) and load shedding (A8).
 * Whether each one only logs (SHADOW) or acts (ENFORCE) is the signal mode, not this file.
 */
@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.firewall")
public class FirewallProperties {

    private Baseline baseline = new Baseline();
    private Ban ban = new Ban();
    private CredentialStuffing credentialStuffing = new CredentialStuffing();
    private Enumeration enumeration = new Enumeration();
    private RedZone redZone = new RedZone();
    private LoadShed loadShed = new LoadShed();
    private Feedback feedback = new Feedback();

    /** EWMA of requests per interval for the platform, each tenant, route (policy) and API key. */
    @Data
    public static class Baseline {
        /** Length of one sample; the rate compared is requests per interval. */
        private Duration interval = Duration.ofSeconds(10);
        /** EWMA weight of the newest sample (0-1); 0.1 remembers roughly the last 10 intervals. */
        private double alpha = 0.1;
        /** Standard deviations above the mean that count as anomalous. */
        private double anomalyThreshold = 4.0;
        /** Samples a baseline needs before it can flag anything (new tenants and routes are never flagged). */
        private int minSamples = 30;
        /** Requests in the current interval below which nothing is flagged, whatever the z-score. */
        private int minCount = 20;
        /** How long a flag (and the tightening it causes) lasts after the last anomalous request. */
        private Duration hold = Duration.ofSeconds(60);
        /** Idle baselines expire after this long. */
        private Duration ttl = Duration.ofHours(24);
        /** Effective limit multiplier while the route, tenant or key is anomalous (ENFORCE only). */
        private double tightenFactor = 0.5;
    }

    /** Temporary bans with exponential escalation and decay. */
    @Data
    public static class Ban {
        /** Refused requests (429s) counted per caller in this window... */
        private Duration strikeWindow = Duration.ofMinutes(1);
        /** ...and the count that raises a ban: clients that honour Retry-After never get close. */
        private int strikeThreshold = 60;
        /** First ban; each repeat doubles it up to max. */
        private Duration base = Duration.ofMinutes(1);
        private Duration max = Duration.ofHours(1);
        /** One escalation level is forgiven per this much time without a new ban. */
        private Duration decay = Duration.ofHours(1);
    }

    /** Per IP / device on login, OTP and password-reset routes, from /v1/feedback outcomes. */
    @Data
    public static class CredentialStuffing {
        private Duration window = Duration.ofMinutes(10);
        private int minAttempts = 10;
        private int minDistinctUsers = 8;
        private double minFailureRatio = 0.6;
        /** Share of attempts with LOGIN_FAILED_UNKNOWN_USER that marks a combo-list attack (with minAttempts). */
        private double minUnknownUserRatio = 0.5;
        /** MFA_FAILED / OTP_FAILED per IP or device in the window before it counts as code guessing. */
        private int maxSecondFactorFailures = 5;
        /** ACCOUNT_LOCKED reports per IP or device in the window: locking several accounts is an attack. */
        private int minLockouts = 2;
        /** PASSWORD_RESET_REQUESTED per IP or device, for at least minDistinctUsers accounts. */
        private int minResetRequests = 10;
        /** Failed logins on one account in the window, from at least targetedAccountMinIps addresses. */
        private int targetedAccountFailures = 10;
        private int targetedAccountMinIps = 3;
    }

    /** Per caller and route: sequential IDs and distinct paths (from the check's path), 404 ratio (from feedback). */
    @Data
    public static class Enumeration {
        private Duration window = Duration.ofMinutes(5);
        /** Consecutive requests whose numeric ID moves by at most maxStep. */
        private int sequentialRun = 20;
        private int maxStep = 3;
        /** Distinct paths in the window, and the share of requests that hit a new path. */
        private int minDistinctPaths = 100;
        private double minDistinctRatio = 0.9;
        /** Feedback outcomes needed before the 404 ratio counts, and the ratio that flags. */
        private int minNotFoundSamples = 20;
        private double maxNotFoundRatio = 0.5;
    }

    @Data
    public static class RedZone {
        /** Zones expire this long after their last finding unless pinned with a longer expiry. */
        private Duration ttl = Duration.ofHours(6);
        /** Score at which a zone becomes ELEVATED / CRITICAL (findings add points: ban 5, detector 10). */
        private int elevatedScore = 5;
        private int criticalScore = 15;
        /** Effective limit multiplier for callers in an ELEVATED zone. */
        private double throttleFactor = 0.5;
        /** Active zones kept per tenant (oldest dropped first). */
        private int maxPerTenant = 5000;
        /** Pending history rows; when full, rows are dropped (and counted) rather than slowing requests. */
        private int historyQueueCapacity = 1000;
    }

    /**
     * Requests in flight at which traffic is shed, lowest priority first: guests (demo, trial), then tenants
     * whose own traffic is anomalous, then everyone. An extreme platform-wide anomaly also sheds guests.
     */
    @Data
    public static class LoadShed {
        private int guestInFlight = 300;
        private int anomalousTenantInFlight = 450;
        private int allInFlight = 600;
        private double extremeThreshold = 8.0;
        private long retryAfterSeconds = 5;
    }

    /** Decisions remembered (in memory) so /v1/feedback can be linked to them by decisionId. */
    @Data
    public static class Feedback {
        private int maxContexts = 50_000;
        private Duration contextTtl = Duration.ofMinutes(5);
    }
}
