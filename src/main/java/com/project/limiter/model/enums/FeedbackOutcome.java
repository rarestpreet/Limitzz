package com.project.limiter.model.enums;

/** What the protected application reports about a request it let through (A4). */
public enum FeedbackOutcome {
    /** The operation succeeded (for a login: correct credentials). */
    SUCCESS,
    /** The operation failed (for a login: wrong username or password). */
    FAILURE
}
