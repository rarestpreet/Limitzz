package com.project.limiter.cache.impl;

import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.model.protection.TenantProtection;
import com.project.limiter.repository.CustomerRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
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
        Optional<TenantProtection> loaded = customerRepository.findProtectionById(customerId);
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
