package com.project.limiter.cache.impl;

import com.project.limiter.cache.TrafficOverrideCacheService;
import com.project.limiter.model.TrafficOverride;
import com.project.limiter.repository.TrafficOverrideRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
public class InMemoryTrafficOverrideCacheServiceImpl implements TrafficOverrideCacheService {

    // Changes evict immediately on this instance; the TTL bounds staleness on other instances and picks up expiry
    private static final Duration TTL = Duration.ofSeconds(30);
    private static final int MAX_TENANTS = 50_000;

    private record Entry(List<TrafficOverride> overrides, Instant expiresAt) {
    }

    private final TrafficOverrideRepository repository;
    private final ConcurrentHashMap<UUID, Entry> cache = new ConcurrentHashMap<>();

    @Override
    public List<TrafficOverride> getActive(UUID customerId) {
        Entry entry = cache.get(customerId);
        Instant now = Instant.now();
        if (entry != null && now.isBefore(entry.expiresAt())) {
            return entry.overrides();
        }
        List<TrafficOverride> loaded = List.copyOf(repository.findActive(customerId, now));
        if (cache.size() >= MAX_TENANTS) {
            cache.clear();
        }
        cache.put(customerId, new Entry(loaded, now.plus(TTL)));
        return loaded;
    }

    @Override
    public void evict(UUID customerId) {
        cache.remove(customerId);
    }
}
