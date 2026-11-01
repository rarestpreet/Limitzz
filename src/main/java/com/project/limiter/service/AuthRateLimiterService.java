package com.project.limiter.service;

public interface AuthRateLimiterService {

    /**
     * Checks if login attempts from the given IP or for the given email are currently allowed.
     * Throws RateLimitExceededException with Retry-After if locked out.
     */
    void checkLoginAllowed(String clientIp, String email);

    /**
     * Records a failed login attempt for the IP and email composite.
     * Triggers temporary lockout after 5 failed attempts within 15 minutes.
     */
    void recordLoginFailure(String clientIp, String email);

    /**
     * Records a successful login attempt, resetting the failed attempts counter.
     */
    void recordLoginSuccess(String clientIp, String email);

    /**
     * Checks and records a password reset OTP generation request.
     * Throws RateLimitExceededException with Retry-After if request rate exceeds threshold
     * (max 3 requests per 15 minutes per email/IP composite, max 10 requests per hour per IP).
     */
    void checkAndRecordOtpRequest(String clientIp, String email);
}
