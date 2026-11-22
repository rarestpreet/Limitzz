package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.AbuseProperties;
import com.project.limiter.model.enums.WatchReason;
import com.project.limiter.model.enums.WatchSubjectType;
import com.project.limiter.service.WatchlistService;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class WatchlistServiceImpl implements WatchlistService {

    private static final String KEY_PREFIX = "watch:";
    private static final String INDEX_KEY = "watch:index";

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<Long> watchMarkScript;
    private final StringRedisTemplate stringRedisTemplate;
    private final AbuseProperties abuseProperties;

    @Override
    public void mark(WatchSubjectType type, String subject, WatchReason reason) {
        if (subject == null || subject.isBlank()) {
            return;
        }
        String key = key(type, subject);
        try {
            Object isNew = scriptRunner.execute(new ScriptCall(watchMarkScript, List.of(key, INDEX_KEY), List.of(
                    reason.name(),
                    String.valueOf(System.currentTimeMillis()),
                    String.valueOf(abuseProperties.getWatchlist().getTtl().toMillis()),
                    String.valueOf(abuseProperties.getWatchlist().getMaxEntries()))));
            if (Long.valueOf(1L).equals(isNew) || LogThrottle.shouldLog(key + ":" + reason, 60_000L)) {
                log.warn("[watch] {} {} marked: {}", type, subject, reason);
            }
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("watchlist-error", 10_000L)) {
                log.warn("Could not record watchlist entry {} {} ({}): {}", type, subject, reason, ex.getMessage());
            }
        }
    }

    @Override
    public List<Map<String, Object>> list(int limit) {
        int bounded = Math.max(1, Math.min(limit, 500));
        Set<String> keys = stringRedisTemplate.opsForZSet().reverseRange(INDEX_KEY, 0, bounded - 1);
        List<Map<String, Object>> entries = new ArrayList<>();
        if (keys == null) {
            return entries;
        }
        for (String key : keys) {
            Map<Object, Object> hash = stringRedisTemplate.opsForHash().entries(key);
            if (hash.isEmpty()) {
                continue; // expired since it was indexed
            }
            String rest = key.substring(KEY_PREFIX.length());
            int colon = rest.indexOf(':');
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("type", rest.substring(0, colon));
            entry.put("subject", rest.substring(colon + 1));
            entry.put("count", Long.parseLong(String.valueOf(hash.getOrDefault("count", "0"))));
            Map<String, Long> reasons = new TreeMap<>();
            hash.forEach((field, value) -> {
                String name = String.valueOf(field);
                if (name.startsWith("reason:")) {
                    reasons.put(name.substring("reason:".length()), Long.parseLong(String.valueOf(value)));
                }
            });
            entry.put("reasons", reasons);
            entry.put("firstSeen", toInstant(hash.get("firstSeen")));
            entry.put("lastSeen", toInstant(hash.get("lastSeen")));
            entries.add(entry);
        }
        return entries;
    }

    @Override
    public boolean remove(WatchSubjectType type, String subject) {
        String key = key(type, subject);
        stringRedisTemplate.opsForZSet().remove(INDEX_KEY, key);
        Boolean deleted = stringRedisTemplate.delete(key);
        if (Boolean.TRUE.equals(deleted)) {
            log.info("[watch] {} {} removed by operator", type, subject);
        }
        return Boolean.TRUE.equals(deleted);
    }

    private static String key(WatchSubjectType type, String subject) {
        return KEY_PREFIX + type.name() + ":" + subject;
    }

    private static String toInstant(Object epochMs) {
        if (epochMs == null) {
            return null;
        }
        try {
            return Instant.ofEpochMilli(Long.parseLong(String.valueOf(epochMs))).toString();
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
