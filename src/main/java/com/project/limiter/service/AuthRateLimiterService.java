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

    /**
     * Counts one attempt to use a password reset OTP, per account and whatever the IP. Call it before comparing
     * the code, so parallel guesses cannot all be compared before any of them is counted.
     * Throws RateLimitExceededException with Retry-After above the limit (default 5 per 15 minutes).
     */
    void recordOtpAttempt(String email);

    /** Clears the OTP attempts of an account after a successful password reset. */
    void clearOtpAttempts(String email);
}
