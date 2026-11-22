package com.project.limiter.actuator;

import com.project.limiter.firewall.DecisionContextStore;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.service.LoadShedService;
import com.project.limiter.service.RedZoneService;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.actuate.endpoint.annotation.Endpoint;
import org.springframework.boot.actuate.endpoint.annotation.ReadOperation;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;

/**
 * Operator view of the adaptive protection (GET /actuator/firewall): load shedding state, in-process caches,
 * red zone history queue, feedback links, and Redis memory (used by the k6 evaluation report for memory growth).
 * Reachable only from the host, like every actuator path except health.
 */
@Component
@Endpoint(id = "firewall")
@RequiredArgsConstructor
public class FirewallEndpoint {

    private final LoadShedService loadShedService;
    private final FirewallStateCache stateCache;
    private final RedZoneService redZoneService;
    private final DecisionContextStore contextStore;
    private final StringRedisTemplate stringRedisTemplate;

    @ReadOperation
    public Map<String, Object> status() {
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("loadShed", loadShedService.status());
        status.put("cache", stateCache.sizes());
        status.put("redZoneHistory", redZoneService.historyStats());
        status.put("feedbackContexts", contextStore.size());
        status.put("redis", redis());
        return status;
    }

    private Map<String, Object> redis() {
        Map<String, Object> redis = new LinkedHashMap<>();
        try {
            Properties memory = stringRedisTemplate.execute((RedisCallback<Properties>) c -> c.serverCommands().info("memory"));
            Long keys = stringRedisTemplate.execute(RedisConnection::dbSize);
            if (memory != null) {
                redis.put("usedMemoryBytes", Long.parseLong(memory.getProperty("used_memory", "0")));
                redis.put("usedMemoryHuman", memory.getProperty("used_memory_human"));
            }
            redis.put("keys", keys);
        } catch (Exception ex) {
            redis.put("error", ex.getMessage());
        }
        return redis;
    }
}
