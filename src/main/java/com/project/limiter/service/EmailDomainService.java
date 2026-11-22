package com.project.limiter.service;

/**
 * Email checks used at sign-up (I6): disposable domains, deliverability (MX) and alias normalisation.
 */
public interface EmailDomainService {

    enum Deliverability { DELIVERABLE, UNDELIVERABLE, UNKNOWN }

    /** Lower-cased domain part, or an empty string. */
    String domainOf(String email);

    boolean isDisposable(String domain);

    /**
     * DNS check: UNDELIVERABLE only for a definite answer (domain does not exist, or a null MX record per RFC 7505);
     * timeouts and resolver errors return UNKNOWN so sign-up never depends on DNS availability.
     */
    Deliverability deliverability(String domain);

    /**
     * Canonical form used to detect aliases: lower case, "+tag" removed, and for Gmail dots removed and
     * googlemail.com mapped to gmail.com.
     */
    String normalize(String email);
}
