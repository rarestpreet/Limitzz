package com.project.limiter.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

/**
 * Raised by platform abuse detectors running in ENFORCE mode (identity churn, token tampering, sign-up abuse).
 * Velocity-style refusals use 429 with Retry-After; content refusals (an unusable email domain) use 400.
 */
@Getter
public class AbuseDetectedException extends RuntimeException {

    private final HttpStatus status;
    private final Long retryAfterSeconds;
    /** Short machine-readable cause, e.g. IDENTITY_CHURN or DISPOSABLE_EMAIL. */
    private final String code;

    public AbuseDetectedException(String message, HttpStatus status, Long retryAfterSeconds, String code) {
        super(message);
        this.status = status;
        this.retryAfterSeconds = retryAfterSeconds;
        this.code = code;
    }
}
