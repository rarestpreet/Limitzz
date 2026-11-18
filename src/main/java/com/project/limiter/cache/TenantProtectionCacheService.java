package com.project.limiter.cache;

import com.project.limiter.model.protection.TenantProtection;

import java.util.Optional;
import java.util.UUID;

/**
 * Short-lived cache of tenant protection settings so /v1/check never reads the customers table per request.
 */
public interface TenantProtectionCacheService {

    Optional<TenantProtection> get(UUID customerId);

    void evict(UUID customerId);
}
