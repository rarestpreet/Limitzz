package com.project.limiter.service;

import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.model.identity.RequestTraits;

/**
 * Identity churn and token tampering on the free demo (I5). Suspicious devices, IP ranges, device signals and
 * guests are put on the watchlist; in ENFORCE mode the request is refused with 429.
 */
public interface GuestAbuseService {

    void assess(GuestIdentity guest, RequestTraits traits);
}
