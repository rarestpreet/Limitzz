package com.project.limiter.cache;

import com.project.limiter.model.Policy;

import java.util.Optional;
import java.util.UUID;

public interface PolicyCacheService {

    Optional<Policy> getById(UUID policyId);

    Optional<Policy> getByEndpoint(UUID customerId, String endpoint);

    Optional<Policy> getByProjectAndEndpoint(UUID projectId, String endpoint);

    void put(Policy policy);

    void evict(Policy policy);

    void evictById(UUID policyId);

    void clear();
}
