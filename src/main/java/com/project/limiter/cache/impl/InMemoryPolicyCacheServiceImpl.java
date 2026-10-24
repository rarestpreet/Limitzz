package com.project.limiter.cache.impl;

import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.model.Policy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
public class InMemoryPolicyCacheServiceImpl implements PolicyCacheService {

    private static final Duration DEFAULT_TTL = Duration.ofMinutes(5);

    private record CacheEntry(Policy policy, Instant expiresAt) {
        boolean isExpired() {
            return expiresAt != null && Instant.now().isAfter(expiresAt);
        }
    }

    private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();

    @Override
    public Optional<Policy> getById(UUID policyId) {
        if (policyId == null) {
            return Optional.empty();
        }
        return getFromCache("id:" + policyId);
    }

    @Override
    public Optional<Policy> getByEndpoint(UUID customerId, String endpoint) {
        if (customerId == null || endpoint == null) {
            return Optional.empty();
        }
        return getFromCache("cust:" + customerId + ":ep:" + endpoint.trim());
    }

    @Override
    public Optional<Policy> getByProjectAndEndpoint(UUID projectId, String endpoint) {
        if (projectId == null || endpoint == null) {
            return Optional.empty();
        }
        return getFromCache("proj:" + projectId + ":ep:" + endpoint.trim());
    }

    @Override
    public void put(Policy policy) {
        if (policy == null || policy.getId() == null) {
            return;
        }

        Instant expiresAt = Instant.now().plus(DEFAULT_TTL);
        CacheEntry entry = new CacheEntry(policy, expiresAt);

        cache.put("id:" + policy.getId(), entry);

        if (policy.getProject() != null) {
            if (policy.getEndpoint() != null) {
                cache.put("proj:" + policy.getProject().getId() + ":ep:" + policy.getEndpoint().trim(), entry);
            }
            if (policy.getProject().getCustomer() != null && policy.getEndpoint() != null) {
                cache.put("cust:" + policy.getProject().getCustomer().getId() + ":ep:" + policy.getEndpoint().trim(), entry);
            }
        }
        log.debug("Cached policy ID: {} for endpoint: {}", policy.getId(), policy.getEndpoint());
    }

    @Override
    public void evict(Policy policy) {
        if (policy == null) {
            return;
        }
        if (policy.getId() != null) {
            cache.remove("id:" + policy.getId());
        }
        if (policy.getProject() != null && policy.getEndpoint() != null) {
            cache.remove("proj:" + policy.getProject().getId() + ":ep:" + policy.getEndpoint().trim());
            if (policy.getProject().getCustomer() != null) {
                cache.remove("cust:" + policy.getProject().getCustomer().getId() + ":ep:" + policy.getEndpoint().trim());
            }
        }
        log.debug("Evicted policy ID: {}", policy.getId());
    }

    @Override
    public void evictById(UUID policyId) {
        if (policyId == null) {
            return;
        }
        cache.remove("id:" + policyId);
        // Clean any secondary index referencing this policyId
        cache.entrySet().removeIf(e -> e.getValue().policy() != null && policyId.equals(e.getValue().policy().getId()));
        log.debug("Evicted policy by ID: {}", policyId);
    }

    @Override
    public void clear() {
        cache.clear();
        log.info("Cleared in-memory policy cache");
    }

    private Optional<Policy> getFromCache(String key) {
        CacheEntry entry = cache.get(key);
        if (entry == null) {
            return Optional.empty();
        }
        if (entry.isExpired()) {
            cache.remove(key);
            return Optional.empty();
        }
        return Optional.ofNullable(entry.policy());
    }
}
