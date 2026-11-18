package com.project.limiter.exception;

import com.project.limiter.model.enums.ReasonCode;

import lombok.Getter;

/**
 * Thrown when a customer's plan allowance (API key quotas, active key count, guest demo checks) is used up.
 * Mapped to 403 so it is never confused with the 429 a policy returns for the customer's own end users.
 */
@Getter
public class QuotaExceededException extends RuntimeException {

    /** Seconds until the quota resets, or null when it never resets (lifetime quotas, key counts). */
    private final Long retryAfterSeconds;

    /** Which quota ran out, when known (API key daily or lifetime quota); null for other plan limits. */
    private final ReasonCode reason;

    public QuotaExceededException(String message) {
        this(message, null, null);
    }

    public QuotaExceededException(String message, Long retryAfterSeconds) {
        this(message, retryAfterSeconds, null);
    }

    public QuotaExceededException(String message, Long retryAfterSeconds, ReasonCode reason) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
        this.reason = reason;
    }
}
