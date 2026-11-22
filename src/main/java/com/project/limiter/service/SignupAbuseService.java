package com.project.limiter.service;

import com.project.limiter.model.identity.RequestTraits;

/**
 * Sign-up abuse rules (I6): velocity per IP range, device and device signal; disposable and undeliverable email
 * domains; aliases of existing accounts. Findings are put on the watchlist; in ENFORCE mode the sign-up is refused.
 */
public interface SignupAbuseService {

    /**
     * @param email           requested email
     * @param normalizedEmail canonical form of the email (alias detection)
     * @param deviceKey       server-side device key of the request (IP range + request fingerprint)
     */
    void assess(String email, String normalizedEmail, String deviceKey, RequestTraits traits);

    /** Records that the long-window per-device account limit (I3) refused a sign-up. */
    void recordDeviceLimit(String deviceKey);
}
