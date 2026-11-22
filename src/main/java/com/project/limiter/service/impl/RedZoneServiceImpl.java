package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.FirewallProperties;
import com.project.limiter.dto.request.PinRedZoneRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.RedZoneEventResponse;
import com.project.limiter.dto.response.RedZoneResponse;
import com.project.limiter.firewall.FirewallKeys;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.firewall.Subject;
import com.project.limiter.model.RedZoneEvent;
import com.project.limiter.model.enums.BanCause;
import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.RedZoneLevel;
import com.project.limiter.repository.RedZoneEventRepository;
import com.project.limiter.service.RedZoneService;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Pageable;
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
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

@Slf4j
@Service
@RequiredArgsConstructor
public class RedZoneServiceImpl implements RedZoneService {

    private static final int HISTORY_BATCH = 100;

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> redZoneRaiseScript;
    private final RedisScript<Long> redZonePinScript;
    private final StringRedisTemplate stringRedisTemplate;
    private final RedZoneEventRepository redZoneEventRepository;
    private final FirewallProperties firewallProperties;
    private final FirewallStateCache stateCache;

    private BlockingQueue<RedZoneEvent> historyQueue;
    private final AtomicLong written = new AtomicLong();
    private final AtomicLong dropped = new AtomicLong();
    private final AtomicLong failed = new AtomicLong();
    private volatile boolean running = true;
    private Thread historyWriter;

    @PostConstruct
    void startHistoryWriter() {
        historyQueue = new ArrayBlockingQueue<>(Math.max(1, firewallProperties.getRedZone().getHistoryQueueCapacity()));
        historyWriter = new Thread(this::drainHistory, "RedZoneHistory");
        historyWriter.setDaemon(true);
        historyWriter.start();
    }

    @PreDestroy
    void stopHistoryWriter() {
        running = false;
        historyWriter.interrupt();
    }

    @Override
    public RedZoneLevel raise(UUID customerId, Subject subject, String reason, int points) {
        FirewallProperties.RedZone config = firewallProperties.getRedZone();
        String key = FirewallKeys.zone(customerId, subject);
        try {
            Object reply = scriptRunner.execute(new ScriptCall(redZoneRaiseScript,
                    List.of(key, FirewallKeys.zoneIndex(customerId)),
                    List.of(reason, String.valueOf(points), String.valueOf(config.getTtl().toMillis()),
                            String.valueOf(config.getElevatedScore()), String.valueOf(config.getCriticalScore()),
                            String.valueOf(config.getMaxPerTenant()))));
            List<?> values = (List<?>) reply;
            RedZoneLevel before = RedZoneLevel.ofOrdinal(((Number) values.get(0)).longValue());
            RedZoneLevel after = RedZoneLevel.ofOrdinal(((Number) values.get(1)).longValue());
            stateCache.putZone(key, after, false, System.currentTimeMillis());
            if (before != after) {
                log.warn("[red-zone] tenant {} {} {} {} -> {} ({})", customerId, subject.dimension(),
                        LogSanitizer.pseudonymize(subject.value()), before, after, reason);
                record(customerId, subject, before, after, reason, RedZoneEvent.Source.DETECTOR, null, null);
            }
            return after;
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("red-zone-raise-error", 10_000L)) {
                log.warn("Could not record red zone finding {} for tenant {}: {}", reason, customerId, ex.getMessage());
            }
            return RedZoneLevel.NONE;
        }
    }

    @Override
    public RedZoneResponse pin(UUID customerId, PinRedZoneRequest request, String actor) {
        if (request.getLevel() == RedZoneLevel.NONE) {
            throw new IllegalArgumentException("level must be WATCH, ELEVATED or CRITICAL; use DELETE to clear a zone");
        }
        Subject subject = Subject.of(request.getDimension(), request.getValue());
        String key = FirewallKeys.zone(customerId, subject);
        long expiresAt = request.getExpiresAt() != null ? request.getExpiresAt().toEpochMilli() : 0L;
        Object reply = scriptRunner.execute(new ScriptCall(redZonePinScript, List.of(key, FirewallKeys.zoneIndex(customerId)),
                List.of(String.valueOf(request.getLevel().ordinal()), String.valueOf(expiresAt),
                        String.valueOf(firewallProperties.getRedZone().getMaxPerTenant()))));
        RedZoneLevel before = RedZoneLevel.ofOrdinal(((Number) reply).longValue());
        stateCache.putZone(key, request.getLevel(), true, System.currentTimeMillis());
        log.info("[red-zone] tenant {} pinned {} {} at {} by {}", customerId, subject.dimension(),
                LogSanitizer.pseudonymize(subject.value()), request.getLevel(), actor);
        record(customerId, subject, before, request.getLevel(), "OPERATOR_PIN", RedZoneEvent.Source.OPERATOR, actor,
                request.getReason());
        return read(customerId, key, System.currentTimeMillis());
    }

    @Override
    public boolean clear(UUID customerId, RedZoneDimension dimension, String value, String actor, String note) {
        Subject subject = Subject.of(dimension, value);
        if (subject == null) {
            throw new IllegalArgumentException("value is required");
        }
        String key = FirewallKeys.zone(customerId, subject);
        String levelValue = (String) stringRedisTemplate.opsForHash().get(key, "level");
        RedZoneLevel before = levelValue != null ? RedZoneLevel.ofOrdinal(Long.parseLong(levelValue)) : RedZoneLevel.NONE;
        String banKey = FirewallKeys.ban(customerId, subject);
        Boolean banned = stringRedisTemplate.hasKey(banKey);
        stringRedisTemplate.delete(List.of(key, banKey, FirewallKeys.escalation(customerId, subject),
                FirewallKeys.strikes(customerId, subject)));
        stringRedisTemplate.opsForZSet().remove(FirewallKeys.zoneIndex(customerId), key);
        stateCache.removeZone(key);
        stateCache.removeBan(banKey);
        boolean existed = before != RedZoneLevel.NONE || Boolean.TRUE.equals(banned);
        if (existed) {
            log.info("[red-zone] tenant {} cleared {} {} by {}", customerId, dimension, LogSanitizer.pseudonymize(value), actor);
            record(customerId, subject, before, RedZoneLevel.NONE, "OPERATOR_CLEAR", RedZoneEvent.Source.OPERATOR, actor, note);
        }
        return existed;
    }

    @Override
    public List<RedZoneResponse> list(UUID customerId, int limit) {
        int bounded = Math.max(1, Math.min(limit, 500));
        String index = FirewallKeys.zoneIndex(customerId);
        Set<String> keys = stringRedisTemplate.opsForZSet().reverseRange(index, 0, bounded - 1);
        List<RedZoneResponse> zones = new ArrayList<>();
        if (keys == null) {
            return zones;
        }
        long now = System.currentTimeMillis();
        for (String key : keys) {
            RedZoneResponse zone = read(customerId, key, now);
            if (zone == null) {
                stringRedisTemplate.opsForZSet().remove(index, key); // expired since it was indexed
            } else {
                zones.add(zone);
            }
        }
        return zones;
    }

    @Override
    public PageResponse<RedZoneEventResponse> history(UUID customerId, Pageable pageable) {
        return PageResponse.from(redZoneEventRepository.findByCustomerId(customerId, pageable).map(e -> RedZoneEventResponse.builder()
                .id(e.getId())
                .dimension(e.getDimension().name())
                .value(e.getValue())
                .levelBefore(e.getLevelBefore().name())
                .levelAfter(e.getLevelAfter().name())
                .reason(e.getReason())
                .source(e.getSource().name())
                .actor(e.getActor())
                .note(e.getNote())
                .createdAt(e.getCreatedAt())
                .build()));
    }

    @Override
    public Map<String, Long> historyStats() {
        Map<String, Long> stats = new LinkedHashMap<>();
        stats.put("pending", (long) historyQueue.size());
        stats.put("written", written.get());
        stats.put("dropped", dropped.get());
        stats.put("failed", failed.get());
        return stats;
    }

    private RedZoneResponse read(UUID customerId, String key, long now) {
        Map<Object, Object> hash = stringRedisTemplate.opsForHash().entries(key);
        if (hash.isEmpty()) {
            return null;
        }
        String rest = key.substring((FirewallKeys.ZONE_PREFIX + customerId + ":").length());
        int colon = rest.indexOf(':');
        RedZoneDimension dimension = RedZoneDimension.valueOf(rest.substring(0, colon));
        String value = rest.substring(colon + 1);
        RedZoneLevel level = RedZoneLevel.ofOrdinal(parseLong(hash.get("level")));
        Map<String, Long> reasons = new TreeMap<>();
        hash.forEach((field, count) -> {
            String name = String.valueOf(field);
            if (name.startsWith("reason:")) {
                reasons.put(name.substring("reason:".length()), parseLong(count));
            }
        });
        long expiresAt = parseLong(hash.get("expiresAt"));
        RedZoneResponse.RedZoneResponseBuilder builder = RedZoneResponse.builder()
                .dimension(dimension.name())
                .value(value)
                .level(level.name())
                .action(RedZoneService.actionOf(level))
                .pinned(parseLong(hash.get("pinned")) == 1L)
                .score(parseLong(hash.get("score")))
                .reasons(reasons)
                .firstSeen(toInstant(parseLong(hash.get("firstSeen"))))
                .lastSeen(toInstant(parseLong(hash.get("lastSeen"))))
                .expiresAt(expiresAt > 0 ? toInstant(expiresAt) : null);
        String banKey = FirewallKeys.ban(customerId, new Subject(dimension, value));
        Long banTtl = stringRedisTemplate.getExpire(banKey, TimeUnit.MILLISECONDS);
        if (banTtl != null && banTtl > 0) {
            String cause = stringRedisTemplate.opsForValue().get(banKey);
            builder.bannedUntil(toInstant(now + banTtl))
                    .banReason(BanCause.ofCode(cause != null ? parseLong(cause) : 1L).reason().name());
        }
        return builder.build();
    }

    private void record(UUID customerId, Subject subject, RedZoneLevel before, RedZoneLevel after, String reason,
                        RedZoneEvent.Source source, String actor, String note) {
        RedZoneEvent event = RedZoneEvent.builder()
                .customerId(customerId)
                .dimension(subject.dimension())
                .value(subject.value())
                .levelBefore(before)
                .levelAfter(after)
                .reason(reason)
                .source(source)
                .actor(actor)
                .note(note)
                .build();
        if (!historyQueue.offer(event)) {
            // Never slow a request down for the audit trail: count and drop
            dropped.incrementAndGet();
            if (LogThrottle.shouldLog("red-zone-history-full", 60_000L)) {
                log.warn("Red zone history queue is full ({} pending); dropping rows ({} dropped so far)",
                        historyQueue.size(), dropped.get());
            }
        }
    }

    private void drainHistory() {
        List<RedZoneEvent> batch = new ArrayList<>(HISTORY_BATCH);
        while (running) {
            try {
                RedZoneEvent first = historyQueue.poll(1, TimeUnit.SECONDS);
                if (first == null) {
                    continue;
                }
                batch.add(first);
                historyQueue.drainTo(batch, HISTORY_BATCH - 1);
                redZoneEventRepository.saveAll(batch);
                written.addAndGet(batch.size());
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception ex) {
                failed.addAndGet(batch.size());
                if (LogThrottle.shouldLog("red-zone-history-error", 60_000L)) {
                    log.warn("Could not write {} red zone history rows: {}", batch.size(), ex.getMessage());
                }
            } finally {
                batch.clear();
            }
        }
    }

    private static long parseLong(Object value) {
        if (value == null) {
            return 0L;
        }
        try {
            return (long) Double.parseDouble(String.valueOf(value));
        } catch (NumberFormatException ex) {
            return 0L;
        }
    }

    private static String toInstant(long epochMs) {
        return epochMs > 0 ? Instant.ofEpochMilli(epochMs).toString() : null;
    }
}
