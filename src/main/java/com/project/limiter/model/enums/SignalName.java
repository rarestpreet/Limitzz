package com.project.limiter.model.enums;

import java.util.Map;

/**
 * Protection signals with an off / shadow / enforce rollout mode. Every new detector adds an entry here and
 * ships with SHADOW as its default.
 *
 * TENANT signals protect customers' APIs and can be set per policy and per tenant. PLATFORM signals protect
 * Limitzz itself (free demo, sign-up) and are set only globally (limitzz.protection.signal-defaults).
 */
public enum SignalName {
    /** Stricter per-caller guard on sensitive routes (login, OTP, signup, password reset, search, checkout). */
    SENSITIVE_ROUTE_GUARD(Scope.TENANT),
    /** Many new demo guest identities from one device, IP range or device signal (I5). */
    IDENTITY_CHURN(Scope.PLATFORM),
    /** Forged or malformed demo guest tokens (I5). */
    TOKEN_TAMPERING(Scope.PLATFORM),
    /** Sign-up velocity, disposable or undeliverable email domains, and email aliases (I6). */
    SIGNUP_ABUSE(Scope.PLATFORM),
    /** Traffic far above the learned baseline of the route, tenant, API key or platform; ENFORCE also tightens limits (A2, A3). */
    TRAFFIC_ANOMALY(Scope.TENANT),
    /** Temporary bans for callers that keep sending requests after being refused, escalating on repeat (A3). */
    TEMPORARY_BAN(Scope.TENANT),
    /** Many usernames with a high failure ratio from one IP or device on login, OTP and password-reset routes (A5). */
    CREDENTIAL_STUFFING(Scope.TENANT),
    /** Sequential ID walks, many distinct paths, or a high share of 404s from one caller (A6). */
    ENUMERATION(Scope.TENANT),
    /** Detector-raised red zones: ELEVATED throttles, CRITICAL blocks. Operator pins apply in SHADOW too (A7). */
    RED_ZONE(Scope.TENANT),
    /** Shedding low-priority traffic when the platform is overloaded (A8). */
    LOAD_SHED(Scope.PLATFORM);

    public enum Scope {
        TENANT,
        PLATFORM
    }

    private final Scope scope;

    SignalName(Scope scope) {
        this.scope = scope;
    }

    public Scope scope() {
        return scope;
    }

    /** Rejects platform-scoped signals in tenant or policy settings (they are set globally only). */
    public static void requireTenantScope(Map<SignalName, ?> modes) {
        if (modes == null) {
            return;
        }
        for (SignalName signal : modes.keySet()) {
            if (signal != null && signal.scope() != Scope.TENANT) {
                throw new IllegalArgumentException(signal + " protects Limitzz itself and cannot be set per account or policy");
            }
        }
    }
}
