package com.project.limiter.model.enums;

/**
 * Protection signals whose rollout mode can be set per tenant and per policy.
 * Every new detector adds an entry here and ships with SHADOW as its default.
 */
public enum SignalName {
    /** Stricter per-caller guard on sensitive routes (login, OTP, signup, password reset, search, checkout). */
    SENSITIVE_ROUTE_GUARD
}
