package com.project.limiter.firewall;

import com.project.limiter.model.enums.BanCause;
import com.project.limiter.model.enums.RedZoneLevel;
import com.project.limiter.utils.LogThrottle;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-process copy of the adaptive protection state learned from Redis replies: anomaly flags, active bans and
 * red zones at ELEVATED or above. It lets /v1/check tighten limits before the Redis call is prepared and refuse
 * a banned caller without touching Redis at all (cheap under attack). Redis stays the source of truth; entries
 * here are short-lived, bounded and refreshed by every reply.
 */
@Slf4j
@Component
public class FirewallStateCache {

    private static final int MAX_ENTRIES = 100_000;
    /** Zone levels are re-confirmed by Redis on every check; a cached level older than this is ignored. */
    private static final long ZONE_FRESH_MS = 10_000L;

    public record Ban(long untilMs, BanCause cause) {
    }

    public record Zone(RedZoneLevel level, boolean pinned, long seenAtMs) {
    }

    private final Map<String, Long> anomalies = new ConcurrentHashMap<>();
    private final Map<String, Ban> bans = new ConcurrentHashMap<>();
    private final Map<String, Zone> zones = new ConcurrentHashMap<>();
    private final Map<String, Long> recentFindings = new ConcurrentHashMap<>();
    private volatile long globalScore;
    private volatile long globalScoreAtMs;

    public boolean isAnomalous(String baselineKey, long nowMs) {
        Long until = anomalies.get(baselineKey);
        return until != null && until > nowMs;
    }

    public void setAnomalous(String baselineKey, boolean anomalous, long untilMs) {
        if (anomalous) {
            putBounded(anomalies, baselineKey, untilMs);
        } else {
            anomalies.remove(baselineKey);
        }
    }

    /** Platform-wide z-score x 100 from the most recent check (used by load shedding). */
    public void setGlobalScore(long scoreTimes100, long nowMs) {
        this.globalScore = scoreTimes100;
        this.globalScoreAtMs = nowMs;
    }

    public long globalScore(long nowMs) {
        return nowMs - globalScoreAtMs < ZONE_FRESH_MS ? globalScore : 0L;
    }

    public Ban ban(String banKey, long nowMs) {
        Ban ban = bans.get(banKey);
        if (ban != null && ban.untilMs() <= nowMs) {
            bans.remove(banKey, ban);
            return null;
        }
        return ban;
    }

    public void putBan(String banKey, long untilMs, BanCause cause) {
        putBounded(bans, banKey, new Ban(untilMs, cause));
    }

    public void removeBan(String banKey) {
        bans.remove(banKey);
    }

    public Zone zone(String zoneKey, long nowMs) {
        Zone zone = zones.get(zoneKey);
        if (zone != null && nowMs - zone.seenAtMs() > ZONE_FRESH_MS) {
            zones.remove(zoneKey, zone);
            return null;
        }
        return zone;
    }

    public void putZone(String zoneKey, RedZoneLevel level, boolean pinned, long nowMs) {
        if (level.ordinal() >= RedZoneLevel.ELEVATED.ordinal()) {
            putBounded(zones, zoneKey, new Zone(level, pinned, nowMs));
        } else {
            zones.remove(zoneKey);
        }
    }

    public void removeZone(String zoneKey) {
        zones.remove(zoneKey);
    }

    /**
     * True at most once per interval for a finding (subject + reason), so an attacker who keeps tripping a
     * detector does not cost a Redis write per request.
     */
    public boolean shouldRecordFinding(String findingKey, long intervalMs, long nowMs) {
        Long last = recentFindings.get(findingKey);
        if (last != null && nowMs - last < intervalMs) {
            return false;
        }
        putBounded(recentFindings, findingKey, nowMs);
        return true;
    }

    public Map<String, Integer> sizes() {
        return Map.of("anomalies", anomalies.size(), "bans", bans.size(), "zones", zones.size(),
                "recentFindings", recentFindings.size());
    }

    @Scheduled(fixedDelay = 30_000L)
    public void purgeExpired() {
        long now = System.currentTimeMillis();
        anomalies.values().removeIf(until -> until <= now);
        bans.values().removeIf(ban -> ban.untilMs() <= now);
        zones.values().removeIf(zone -> now - zone.seenAtMs() > ZONE_FRESH_MS);
        recentFindings.values().removeIf(at -> now - at > 600_000L);
    }

    private static <V> void putBounded(Map<String, V> map, String key, V value) {
        if (map.size() >= MAX_ENTRIES && !map.containsKey(key)) {
            if (LogThrottle.shouldLog("firewall-cache-full", 60_000L)) {
                log.warn("Firewall state cache is full ({} entries); new entries rely on Redis only", MAX_ENTRIES);
            }
            return;
        }
        map.put(key, value);
    }
}
