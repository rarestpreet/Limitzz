package com.project.limiter.model.identity;

import java.util.List;

/**
 * Stable, server-observed traits of an HTTP request, used to fingerprint the client software.
 * Volatile headers (cookies, auth, forwarding, content length, caching) are excluded so the same browser
 * keeps the same traits across requests and after clearing cookies.
 *
 * tlsFingerprint and deviceSignal are validated here; whether they are used is decided by configuration
 * (TLS: only when the edge provides it) and by the caller (device signals: a client-supplied hint only).
 */
public record RequestTraits(
        String clientIp,
        List<String> headerNames,
        String userAgentFamily,
        String accept,
        String acceptLanguage,
        String acceptEncoding,
        String platformHint,
        String protocol,
        String tlsFingerprint,
        String deviceSignal) {

    /** JA4 (or JA3) fingerprint set by the TLS-terminating edge; empty when absent or not well-formed (I8). */
    public String tlsFingerprint() {
        return tlsFingerprint == null ? "" : tlsFingerprint;
    }

    /** Hashed client device signals from the browser collector ("ds1.<hex>"); empty when absent (I9). */
    public String deviceSignal() {
        return deviceSignal == null ? "" : deviceSignal;
    }
}
