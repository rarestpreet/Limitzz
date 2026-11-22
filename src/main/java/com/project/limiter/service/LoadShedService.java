package com.project.limiter.service;

import java.util.Map;
import java.util.UUID;

/**
 * Global load shedding (A8). Pressure is measured as requests in flight, plus an extreme platform-wide anomaly.
 * Lowest priority goes first: anonymous guests (demo, anonymous trial), then tenants whose own traffic is
 * anomalous, then everyone else; signed-in console users and normal tenants are shed last.
 */
public interface LoadShedService {

    /** 0 = normal, 1 = shed guests, 2 = also shed anomalous tenants, 3 = shed all. */
    int level();

    /** True when this tenant's /v1/check should be shed (the caller still applies the signal mode). */
    boolean shouldShedTenant(UUID customerId);

    /**
     * For guest traffic: throws a 503 with Retry-After when it must be shed and LOAD_SHED is ENFORCE
     * (logs only in SHADOW). Signed-in callers are shed only at level 3.
     */
    void guardGuest(boolean authenticated);

    Map<String, Object> status();
}
