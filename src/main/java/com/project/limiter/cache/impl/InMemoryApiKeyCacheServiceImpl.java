package com.project.limiter.cache.impl;

import com.project.limiter.cache.ApiKeyCacheService;
import com.project.limiter.model.ApiKey;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
public class InMemoryApiKeyCacheServiceImpl implements ApiKeyCacheService {

    private static final Duration DEFAULT_TTL = Duration.ofMinutes(5);
    private static final Duration NEGATIVE_TTL = Duration.ofMinutes(1);

    private record CacheEntry(ApiKey apiKey, Instant expiresAt) {
        boolean isExpired() {
            return expiresAt != null && Instant.now().isAfter(expiresAt);
        }
    }

    private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();

    @Override
    public Optional<ApiKey> getByPrefix(String prefix) {
        if (prefix == null || prefix.isBlank()) {
            return Optional.empty();
        }
        return getFromCache("prefix:" + prefix.trim());
    }

    @Override
    public Optional<ApiKey> getById(UUID apiKeyId) {
        if (apiKeyId == null) {
            return Optional.empty();
        }
        return getFromCache("id:" + apiKeyId);
    }

    @Override
    public void put(ApiKey apiKey) {
        if (apiKey == null || apiKey.getPrefix() == null) {
            return;
        }

        Instant expiresAt = Instant.now().plus(DEFAULT_TTL);
        CacheEntry entry = new CacheEntry(apiKey, expiresAt);

        cache.put("prefix:" + apiKey.getPrefix().trim(), entry);
        if (apiKey.getId() != null) {
            cache.put("id:" + apiKey.getId(), entry);
        }
        log.debug("Cached API key with prefix: {}", apiKey.getPrefix());
    }

    @Override
    public void putNegative(String prefix) {
        if (prefix == null || prefix.isBlank()) {
            return;
        }
        Instant expiresAt = Instant.now().plus(NEGATIVE_TTL);
        cache.put("neg:prefix:" + prefix.trim(), new CacheEntry(null, expiresAt));
        log.debug("Cached negative miss for API key prefix: {}", prefix);
    }

    @Override
    public boolean isNegative(String prefix) {
        if (prefix == null || prefix.isBlank()) {
            return false;
        }
        CacheEntry entry = cache.get("neg:prefix:" + prefix.trim());
        if (entry != null) {
            if (entry.isExpired()) {
                cache.remove("neg:prefix:" + prefix.trim());
                return false;
            }
            return true;
        }
        return false;
    }

    @Override
    public void evictByPrefix(String prefix) {
        if (prefix == null || prefix.isBlank()) {
            return;
        }
        CacheEntry entry = cache.remove("prefix:" + prefix.trim());
        if (entry != null && entry.apiKey() != null && entry.apiKey().getId() != null) {
            cache.remove("id:" + entry.apiKey().getId());
        }
        log.debug("Evicted API key with prefix: {}", prefix);
    }

    @Override
    public void evictById(UUID apiKeyId) {
        if (apiKeyId == null) {
            return;
        }
        CacheEntry entry = cache.remove("id:" + apiKeyId);
        if (entry != null && entry.apiKey() != null && entry.apiKey().getPrefix() != null) {
            cache.remove("prefix:" + entry.apiKey().getPrefix().trim());
        } else {
            cache.entrySet().removeIf(e -> e.getValue().apiKey() != null && apiKeyId.equals(e.getValue().apiKey().getId()));
        }
        log.debug("Evicted API key with ID: {}", apiKeyId);
    }

    @Override
    public void clear() {
        cache.clear();
        log.info("Cleared in-memory API key cache");
    }

    private Optional<ApiKey> getFromCache(String key) {
        CacheEntry entry = cache.get(key);
        if (entry == null) {
            return Optional.empty();
        }
        if (entry.isExpired()) {
            cache.remove(key);
            return Optional.empty();
        }
        return Optional.ofNullable(entry.apiKey());
    }
}
