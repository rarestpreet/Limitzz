package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.service.AbuseCounterService;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class AbuseCounterServiceImpl implements AbuseCounterService {

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> windowCountScript;
    private final ServiceHealthRegistry serviceHealthRegistry;

    @Override
    public List<Count> increment(List<Counter> counters) {
        if (counters.isEmpty() || !serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            return List.of();
        }
        List<ScriptCall> calls = new ArrayList<>(counters.size());
        for (Counter counter : counters) {
            calls.add(new ScriptCall(windowCountScript, List.of(counter.key()), List.of(String.valueOf(counter.window().toMillis()))));
        }
        try {
            List<Object> results = scriptRunner.executeAll(calls);
            List<Count> counts = new ArrayList<>(counters.size());
            for (int i = 0; i < counters.size(); i++) {
                List<?> values = (List<?>) results.get(i);
                counts.add(new Count(counters.get(i), ((Number) values.get(0)).longValue(),
                        Math.max(0L, ((Number) values.get(1)).longValue())));
            }
            return counts;
        } catch (Exception ex) {
            // Detectors fail open: abuse counting must never break the request it observes
            if (LogThrottle.shouldLog("abuse-counter-error", 10_000L)) {
                log.warn("Abuse counters unavailable: {}", ex.getMessage());
            }
            return List.of();
        }
    }
}
