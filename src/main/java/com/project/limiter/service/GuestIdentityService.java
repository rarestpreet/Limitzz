package com.project.limiter.service;

import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.model.identity.RequestTraits;

/**
 * Resolves demo visitors to a server-issued identity (I1). The guest id lives in an HMAC-signed token kept
 * in two places (an HttpOnly cookie and a header the console stores), so losing one copy recovers from the
 * other; the device key anchors quotas to what the server observes, so clearing both still does not reset them.
 */
public interface GuestIdentityService {

    /**
     * @param cookieToken token from the guest cookie, may be null
     * @param headerToken token from the X-Guest-Token header, may be null
     */
    GuestIdentity resolve(RequestTraits traits, String cookieToken, String headerToken);
}
