package com.project.limiter.scheduler;

import com.project.limiter.cache.ApiKeyCacheService;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.enums.ApiKeyStatus;
import com.project.limiter.repository.ApiKeyRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

@Slf4j
@Component
@RequiredArgsConstructor
public class ApiKeyExpirationSweeper {

    private final ApiKeyRepository apiKeyRepository;
    private final ApiKeyCacheService apiKeyCacheService;

    /**
     * Periodically sweeps active API keys whose expiration timestamp has passed.
     * Transitions them to INACTIVE status in PostgreSQL and purges them from the in-memory cache.
     */
    @Scheduled(fixedDelayString = "${limitzz.api-key.expiration-sweeper-ms:60000}")
    @Transactional
    public void sweepExpiredKeys() {
        Instant now = Instant.now();
        List<ApiKey> expiredKeys = apiKeyRepository.findByStatusAndExpiresAtBefore(ApiKeyStatus.ACTIVE, now);

        if (expiredKeys.isEmpty()) {
            return;
        }

        log.info("ApiKeyExpirationSweeper: Found {} expired active API keys to deactivate", expiredKeys.size());

        for (ApiKey key : expiredKeys) {
            key.setStatus(ApiKeyStatus.INACTIVE);
            key.markUpdatedAt();
            apiKeyRepository.save(key);

            apiKeyCacheService.evictById(key.getId());
            apiKeyCacheService.evictByPrefix(key.getPrefix());

            log.info("ApiKeyExpirationSweeper: Transitioned expired API key '{}' (ID: {}) to INACTIVE",
                    key.getPrefix(), key.getId());
        }
    }
}
