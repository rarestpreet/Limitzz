package com.project.limiter.exception;

import lombok.Getter;

/**
 * Thrown when a customer's plan allowance (API key quotas, active key count, guest demo checks) is used up.
 * Mapped to 403 so it is never confused with the 429 a policy returns for the customer's own end users.
 */
@Getter
public class QuotaExceededException extends RuntimeException {

    /** Seconds until the quota resets, or null when it never resets (lifetime quotas, key counts). */
    private final Long retryAfterSeconds;

    public QuotaExceededException(String message) {
        super(message);
        this.retryAfterSeconds = null;
    }

    public QuotaExceededException(String message, Long retryAfterSeconds) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
