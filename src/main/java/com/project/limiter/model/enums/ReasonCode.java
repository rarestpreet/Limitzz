package com.project.limiter.model.enums;

/**
 * Machine-readable reasons attached to every /v1/check decision.
 *
 * Codes marked "emitted" are produced today. Codes marked "reserved" belong to roadmap features and are
 * listed now so SDKs and dashboards can treat them as known values before those features ship.
 * New codes are only ever added; existing codes are never renamed or removed.
 */
public enum ReasonCode {

    // Rate limiting (emitted)
    /** The policy's token bucket or window has no capacity left. */
    RATE_LIMIT_EXCEEDED,
    /** The stricter guard for a sensitive route (login, OTP, signup, reset, search, checkout) denied the request. */
    SENSITIVE_ROUTE_GUARD,

    // Plan quotas (emitted)
    /** The API key used up its daily check allowance. */
    QUOTA_DAILY_EXCEEDED,
    /** The API key used up its lifetime check allowance. */
    QUOTA_LIFETIME_EXCEEDED,

    // Authentication and caller checks (emitted)
    /** No X-API-Key header was sent. */
    API_KEY_MISSING,
    /** The API key is unknown, revoked, inactive or expired. */
    API_KEY_INVALID,
    /** The calling server's IP is not in the key's allowed server IPs. */
    CALLER_IP_NOT_ALLOWED,

    // Request and policy resolution (emitted)
    /** The request body failed validation. */
    INVALID_REQUEST,
    /** No active policy matches the endpoint (and project, if given). */
    POLICY_NOT_FOUND,
    /** Several projects define the endpoint; the request must name projectId. */
    POLICY_AMBIGUOUS,

    // Degraded operation (emitted)
    /** The rate-limit store is unavailable and the policy allows traffic through. */
    SERVICE_DEGRADED_FAIL_OPEN,
    /** The rate-limit store is unavailable and the policy blocks traffic. */
    SERVICE_UNAVAILABLE_FAIL_CLOSED,
    /** An unexpected server error prevented a decision. */
    INTERNAL_ERROR,

    // Operator overrides (emitted)
    /** An operator deny override matched (end-user IP / CIDR, user id or API key). */
    OVERRIDE_DENY,
    /** An operator allow override matched: limits and detectors were skipped (plan quota still applies). */
    OVERRIDE_ALLOW,

    // Policy auto-creation and management keys (emitted, roadmap 4.3)
    /** createIfNotExist created the policy for this endpoint; the request was decided under it. Informational. */
    POLICY_CREATED,
    /** The account reached its cap on policies or projects; nothing was created (403). */
    POLICY_LIMIT_REACHED,
    /** Too many policies auto-created in the last minute for this account (429 with Retry-After). */
    POLICY_CREATION_THROTTLED,
    /** The API key lacks the scope this action needs, e.g. MANAGE for createIfNotExist (403). */
    API_KEY_SCOPE,

    // Adaptive protection (emitted, A1-A8)
    /** Traffic deviates from the learned baseline; limits are tightened while it lasts. Can appear on allowed responses. */
    TRAFFIC_ANOMALY,
    /** A temporary ban is active for this caller (repeated refusals, credential stuffing or enumeration). */
    TEMPORARY_BAN,
    /** Credential-stuffing pattern on an authentication route (reported through /v1/feedback). */
    CREDENTIAL_STUFFING,
    /** Sequential ID access, path scanning or a high 404 ratio. */
    ENUMERATION_SUSPECTED,
    /** The caller belongs to a red zone: ELEVATED tightens limits (can appear on allowed responses), CRITICAL blocks. */
    RED_ZONE,
    /** Request shed during global overload (handled like an unavailable store, following the policy's fail mode). */
    LOAD_SHED,

    // Reserved for roadmap features (not emitted on /v1/check yet)
    /** Reserved (I5): many new guest identities from one IP range or device (emitted on the demo only). */
    IDENTITY_CHURN,
    /** Reserved (I6): sign-up or free-tier abuse rules (emitted on sign-up only). */
    FREE_TIER_ABUSE,
    /** Reserved (D1): known bad network (Tor exit, scanner list, flagged ASN). */
    IP_REPUTATION,
    /** Reserved (D2): bot heuristics matched (headers, timing, honeypot). */
    BOT_SIGNAL,
    /** Reserved (D3): combined risk score above the block threshold. */
    RISK_SCORE_HIGH,
    /** Reserved (D4): the client must solve a challenge before retrying. */
    CHALLENGE_REQUIRED
}
