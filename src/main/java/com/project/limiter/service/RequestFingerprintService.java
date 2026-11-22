package com.project.limiter.service;

import com.project.limiter.model.identity.RequestTraits;

/**
 * Server-side request fingerprint (I2): a keyed hash of the client software's stable request traits.
 * A signal, never proof of identity: identical browser builds collide, and any trait can be forged.
 */
public interface RequestFingerprintService {

    /** Fingerprint of the client software, salted per tenant so values cannot be compared across tenants. */
    String fingerprint(RequestTraits traits, String tenant);

    /** Device key: fingerprint plus the client's IP range (/24 or /48), salted per tenant. */
    String deviceKey(RequestTraits traits, String tenant);
}
