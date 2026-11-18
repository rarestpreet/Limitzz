package com.project.limiter.algorithm;

import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.TokenBucketConfig;
import com.project.limiter.dto.response.Decision;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public non-sealed class TokenBucketAlgorithm implements Algorithm {

    private static final String KEY_PREFIX = "rate-limit:token-bucket:";

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> tokenBucketScript;

    @Override
    public Decision resolveRequest(String bucketKey, AlgorithmConfig config) {
        Decision decision = Algorithm.decode(scriptRunner.execute(prepare(bucketKey, config)), "TokenBucket");
        return Algorithm.requireAllowed(decision, bucketKey);
    }

    @Override
    public ScriptCall prepare(String bucketKey, AlgorithmConfig config) {
        if (!(config instanceof TokenBucketConfig tokenBucketConfig)) {
            throw new IllegalArgumentException("Invalid config type for TokenBucketAlgorithm");
        }
        return new ScriptCall(
                tokenBucketScript,
                List.of(KEY_PREFIX + bucketKey),
                List.of(
                        String.valueOf(tokenBucketConfig.getCapacity()),
                        String.valueOf(tokenBucketConfig.getRefillRate()),
                        String.valueOf(tokenBucketConfig.getRefillIntervalMs()),
                        String.valueOf(tokenBucketConfig.getTtlMs())));
    }
}
