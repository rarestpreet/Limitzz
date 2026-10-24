package com.project.limiter.cache;

import java.time.Duration;
import java.util.Optional;

/**
 * Generic CacheService interface.
 * Implemented currently with high-performance In-Memory ConcurrentHashMap + TTL.
 * Easily swappable to Redis in the future by providing a RedisCacheService implementation.
 */
public interface CacheService<K, V> {

    Optional<V> get(K key);

    void put(K key, V value, Duration ttl);

    void evict(K key);

    void clear();
}
