package com.project.limiter.cache;

import com.project.limiter.model.ApiKey;

import java.util.Optional;
import java.util.UUID;

public interface ApiKeyCacheService {

    Optional<ApiKey> getByPrefix(String prefix);

    Optional<ApiKey> getById(UUID apiKeyId);

    void put(ApiKey apiKey);

    void putNegative(String prefix);

    boolean isNegative(String prefix);

    void evictByPrefix(String prefix);

    void evictById(UUID apiKeyId);

    void clear();
}
