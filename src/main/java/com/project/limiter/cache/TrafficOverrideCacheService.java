package com.project.limiter.cache;

import com.project.limiter.model.TrafficOverride;

import java.util.List;
import java.util.UUID;

/** Active overrides per tenant, held in memory so /v1/check never queries them per request. */
public interface TrafficOverrideCacheService {

    List<TrafficOverride> getActive(UUID customerId);

    void evict(UUID customerId);
}
