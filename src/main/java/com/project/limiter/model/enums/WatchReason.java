package com.project.limiter.model.enums;

/**
 * Why a subject was put on the watchlist. Watch entries are evidence for operators and future detectors
 * (red zones); by themselves they never block anything.
 */
public enum WatchReason {
    /** Many new guest identities from one device, IP range or device signal. */
    IDENTITY_CHURN,
    /** A guest token with the right format but an invalid signature (edited or forged). */
    TOKEN_TAMPERED,
    /** A guest token that is not even well-formed (fuzzing or a broken client). */
    TOKEN_MALFORMED,
    /** Cookie and header copies were both valid but named different guests. */
    TOKEN_COPIES_DISAGREE,
    /** A valid guest token presented by a different client fingerprint than the one it was issued to. */
    TOKEN_FOREIGN_DEVICE,
    /** Too many sign-ups from one IP range, device or device signal in a short window. */
    SIGNUP_VELOCITY,
    /** The device reached the long-window account limit (I3). */
    SIGNUP_DEVICE_LIMIT,
    /** Sign-up with a disposable / throwaway email domain. */
    DISPOSABLE_EMAIL,
    /** Sign-up with an email domain that cannot receive mail (no domain, or a null MX record). */
    UNDELIVERABLE_EMAIL,
    /** Sign-up with an alias of an existing account (for example Gmail dots or plus addressing). */
    EMAIL_ALIAS
}
