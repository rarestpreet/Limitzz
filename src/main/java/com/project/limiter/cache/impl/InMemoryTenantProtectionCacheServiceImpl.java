package com.project.limiter.cache.impl;

import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.model.protection.TenantProtection;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class InMemoryTenantProtectionCacheServiceImpl implements TenantProtectionCacheService {

    // Tenant-level changes are evicted on write on this instance; the TTL bounds staleness on other instances
    private static final Duration TTL = Duration.ofSeconds(60);
    private static final int MAX_ENTRIES = 50_000;
    private static final Duration OUTAGE_RETRY = Duration.ofSeconds(5);

    private record Entry(Optional<TenantProtection> value, Instant expiresAt) {
    }

    private final CustomerRepository customerRepository;
    private final ConcurrentHashMap<UUID, Entry> cache = new ConcurrentHashMap<>();

    @Override
    public Optional<TenantProtection> get(UUID customerId) {
        if (customerId == null) {
            return Optional.empty();
        }
        Entry entry = cache.get(customerId);
        if (entry != null && Instant.now().isBefore(entry.expiresAt())) {
            return entry.value();
        }
        Optional<TenantProtection> loaded;
        try {
            loaded = customerRepository.findProtectionById(customerId);
        } catch (DataAccessException ex) {
            // Database outage: keep serving the last known settings (or the global defaults) instead of failing
            // /v1/check; retry the database after a short pause rather than on every request
            if (LogThrottle.shouldLog("tenant-protection-db", 10_000L)) {
                log.warn("Tenant protection settings unavailable ({}); using {} settings", ex.getMostSpecificCause().getMessage(),
                        entry != null ? "the last known" : "the global default");
            }
            Optional<TenantProtection> fallback = entry != null ? entry.value() : Optional.empty();
            cache.put(customerId, new Entry(fallback, Instant.now().plus(OUTAGE_RETRY)));
            return fallback;
        }
        if (cache.size() >= MAX_ENTRIES) {
            cache.clear();
        }
        cache.put(customerId, new Entry(loaded, Instant.now().plus(TTL)));
        return loaded;
    }

    @Override
    public void evict(UUID customerId) {
        if (customerId != null) {
            cache.remove(customerId);
        }
    }
}
