package com.project.limiter.service;

import com.project.limiter.cache.ApiKeyCacheService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class ApiKeyUsageTracker {

    /** Redis hash of pending (not yet flushed) usage per API key id. */
    public static final String BUFFER_KEY = "usage:apikey:buffer";
    /** Redis hash of last-used epoch milliseconds per API key id. */
    public static final String LAST_USED_KEY = "usage:apikey:last_used";
    private static final String SQL_BULK_UPDATE =
            "UPDATE api_keys SET usage = usage + ?, last_used_at = ?, updated_at = NOW() WHERE id = ?";

    private final RedisTemplate<String, Object> redisTemplate;
    private final JdbcTemplate jdbcTemplate;
    private final ApiKeyCacheService apiKeyCacheService;

    /**
     * Atomically records usage increment and last_used timestamp in Redis buffer.
     * Zero database calls or write locks on the request path.
     */
    public void recordUsage(UUID apiKeyId) {
        if (apiKeyId == null) {
            return;
        }
        try {
            String idStr = apiKeyId.toString();
            redisTemplate.opsForHash().increment(BUFFER_KEY, idStr, 1L);
            redisTemplate.opsForHash().put(LAST_USED_KEY, idStr, String.valueOf(System.currentTimeMillis()));
        } catch (Exception ex) {
            log.error("Failed to record usage in Redis buffer for apiKeyId: {}", apiKeyId, ex);
        }
    }

    /**
     * Backward-compatible alias for recordUsage.
     */
    public void recordUsageAsync(UUID apiKeyId) {
        recordUsage(apiKeyId);
    }

    /**
     * Retrieves any pending un-flushed usage delta from Redis for quota enforcement.
     */
    public long getPendingUsage(UUID apiKeyId) {
        if (apiKeyId == null) {
            return 0L;
        }
        try {
            Object val = redisTemplate.opsForHash().get(BUFFER_KEY, apiKeyId.toString());
            if (val != null) {
                return Long.parseLong(val.toString());
            }
        } catch (Exception ex) {
            log.warn("Failed to get pending usage from Redis buffer for apiKeyId: {}", apiKeyId, ex);
        }
        return 0L;
    }

    /**
     * Periodically flushes buffered usage counts from Redis to PostgreSQL using batch updates.
     * Swaps buffer key atomically so no counts are lost while processing.
     */
    @Scheduled(fixedDelayString = "${limitzz.usage-sync.interval-ms:10000}")
    @Transactional
    public void flushUsageBufferToDatabase() {
        if (!Boolean.TRUE.equals(redisTemplate.hasKey(BUFFER_KEY))) {
            return;
        }

        String batchId = UUID.randomUUID().toString().substring(0, 8);
        String processingBufferKey = "usage:apikey:processing:" + batchId;
        String processingLastUsedKey = "usage:apikey:last_used:" + batchId;

        try {
            // Atomically rename buffer keys so new requests write to fresh buffers immediately
            redisTemplate.rename(BUFFER_KEY, processingBufferKey);
            if (Boolean.TRUE.equals(redisTemplate.hasKey(LAST_USED_KEY))) {
                redisTemplate.rename(LAST_USED_KEY, processingLastUsedKey);
            }
        } catch (Exception ex) {
            log.debug("No pending buffer key to rename or error during rename: {}", ex.getMessage());
            return;
        }

        Map<Object, Object> usageEntries = redisTemplate.opsForHash().entries(processingBufferKey);
        if (usageEntries.isEmpty()) {
            redisTemplate.delete(processingBufferKey);
            redisTemplate.delete(processingLastUsedKey);
            return;
        }

        Map<Object, Object> lastUsedEntries = Collections.emptyMap();
        if (Boolean.TRUE.equals(redisTemplate.hasKey(processingLastUsedKey))) {
            lastUsedEntries = redisTemplate.opsForHash().entries(processingLastUsedKey);
        }

        log.debug("Flushing {} buffered API key usage counts to PostgreSQL...", usageEntries.size());

        List<Object[]> batchArgs = new ArrayList<>(usageEntries.size());
        List<UUID> affectedKeyIds = new ArrayList<>(usageEntries.size());

        for (Map.Entry<Object, Object> entry : usageEntries.entrySet()) {
            try {
                String idStr = entry.getKey().toString();
                UUID keyId = UUID.fromString(idStr);
                long delta = Long.parseLong(entry.getValue().toString());

                Timestamp lastUsed;
                Object tsObj = lastUsedEntries.get(idStr);
                if (tsObj != null) {
                    lastUsed = new Timestamp(Long.parseLong(tsObj.toString()));
                } else {
                    lastUsed = new Timestamp(System.currentTimeMillis());
                }

                batchArgs.add(new Object[]{delta, lastUsed, keyId});
                affectedKeyIds.add(keyId);
            } catch (Exception ex) {
                log.error("Error parsing buffered usage entry: key={}, value={}", entry.getKey(), entry.getValue(), ex);
            }
        }

        if (!batchArgs.isEmpty()) {
            try {
                int[] updateCounts = jdbcTemplate.batchUpdate(SQL_BULK_UPDATE, batchArgs);
                log.info("Successfully executed bulk usage update for {} API keys in PostgreSQL.", updateCounts.length);

                // Clean up processing keys in Redis
                redisTemplate.delete(processingBufferKey);
                redisTemplate.delete(processingLastUsedKey);

                // Evict affected keys from L1 in-memory cache so next reads pick up updated usage counts
                for (UUID id : affectedKeyIds) {
                    apiKeyCacheService.evictById(id);
                }
            } catch (Exception ex) {
                log.error("Failed to execute bulk usage update to PostgreSQL. Restoring buffer counts to Redis...", ex);
                // Merge counts back to buffer so they aren't lost
                for (Map.Entry<Object, Object> entry : usageEntries.entrySet()) {
                    try {
                        long delta = Long.parseLong(entry.getValue().toString());
                        redisTemplate.opsForHash().increment(BUFFER_KEY, entry.getKey().toString(), delta);
                    } catch (Exception ignore) {}
                }
                redisTemplate.delete(processingBufferKey);
                redisTemplate.delete(processingLastUsedKey);
            }
        } else {
            redisTemplate.delete(processingBufferKey);
            redisTemplate.delete(processingLastUsedKey);
        }
    }
}
