package com.project.limiter.model.enums;

/**
 * What the protected application reports about a request it let through (A4). A closed list: unknown values are
 * rejected (400) so detectors only ever see codes they understand. New codes are only added, never renamed.
 *
 * Generic: SUCCESS and FAILURE (any route). Authentication attempts: the codes below tell detectors more than a
 * status code can, e.g. an unknown user (credential stuffing with a combo list) versus a wrong password on a real
 * account (brute force or password spraying). Sending an authentication code marks the request as an
 * authentication attempt even if its route is not recognised as a login route.
 */
public enum FeedbackOutcome {

    /** The operation succeeded (generic). On a login route: correct credentials. */
    SUCCESS(Kind.SUCCESS, false),
    /** The operation failed (generic). On a login route: wrong credentials. */
    FAILURE(Kind.FAILURE, false),

    /** Correct credentials. */
    LOGIN_SUCCESS(Kind.SUCCESS, true),
    /** No account with that username or email. */
    LOGIN_FAILED_UNKNOWN_USER(Kind.UNKNOWN_USER, true),
    /** The account exists; the password was wrong. */
    LOGIN_FAILED_BAD_PASSWORD(Kind.BAD_PASSWORD, true),
    /** The application's own lockout was triggered for the account. */
    ACCOUNT_LOCKED(Kind.LOCKOUT, true),
    /** A second factor (authenticator app, security key, push approval) was wrong or rejected. */
    MFA_FAILED(Kind.SECOND_FACTOR_FAILURE, true),
    /** A one-time code (SMS, email) was wrong or expired. */
    OTP_FAILED(Kind.SECOND_FACTOR_FAILURE, true),
    /** A password-reset message was sent (counted to spot mass reset requests). */
    PASSWORD_RESET_REQUESTED(Kind.RESET_REQUEST, true);

    /** How detectors count an outcome. */
    public enum Kind {
        SUCCESS,
        FAILURE,
        UNKNOWN_USER,
        BAD_PASSWORD,
        LOCKOUT,
        SECOND_FACTOR_FAILURE,
        RESET_REQUEST
    }

    private final Kind kind;
    private final boolean authentication;

    FeedbackOutcome(Kind kind, boolean authentication) {
        this.kind = kind;
        this.authentication = authentication;
    }

    public Kind kind() {
        return kind;
    }

    /** True for the authentication codes (everything except the generic SUCCESS / FAILURE). */
    public boolean isAuthentication() {
        return authentication;
    }

    /** Counts as a failed attempt for failure ratios. */
    public boolean isFailure() {
        return kind == Kind.FAILURE || kind == Kind.UNKNOWN_USER || kind == Kind.BAD_PASSWORD
                || kind == Kind.LOCKOUT || kind == Kind.SECOND_FACTOR_FAILURE;
    }
}
