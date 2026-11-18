package com.project.limiter.algorithm;

import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.AnchoredWindowConfig;
import com.project.limiter.dto.response.Decision;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public non-sealed class AnchoredWindowAlgorithm implements Algorithm {

    private static final String KEY_PREFIX = "rate-limit:anchored:";

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> anchoredWindowScript;

    @Override
    public Decision resolveRequest(String bucketKey, AlgorithmConfig config) {
        Decision decision = Algorithm.decode(scriptRunner.execute(prepare(bucketKey, config)), "AnchoredWindow");
        return Algorithm.requireAllowed(decision, bucketKey);
    }

    @Override
    public ScriptCall prepare(String bucketKey, AlgorithmConfig config) {
        if (!(config instanceof AnchoredWindowConfig anchoredWindowConfig)) {
            throw new IllegalArgumentException("Invalid config type for AnchoredWindowAlgorithm");
        }
        return prepare(bucketKey, anchoredWindowConfig.getLimit(), anchoredWindowConfig.getWindowMs());
    }

    /** Fixed-window call for an explicit allowance (used by the sensitive-route guard). */
    public ScriptCall prepare(String bucketKey, long limit, long windowMs) {
        return new ScriptCall(
                anchoredWindowScript,
                List.of(KEY_PREFIX + bucketKey),
                List.of(String.valueOf(limit), String.valueOf(windowMs)));
    }
}
