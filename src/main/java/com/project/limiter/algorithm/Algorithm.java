package com.project.limiter.algorithm;

import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.exception.RateLimitExceededException;

import java.util.List;

public sealed interface Algorithm permits AnchoredWindowAlgorithm, TokenBucketAlgorithm {

    /** Runs the algorithm on its own; throws RateLimitExceededException when the request is denied. */
    Decision resolveRequest(String bucketKey, AlgorithmConfig config);

    /** Prepares the script call so it can be pipelined with other calls. */
    ScriptCall prepare(String bucketKey, AlgorithmConfig config);

    /** Converts the raw script reply into a decision (never throws on deny). */
    static Decision decode(Object result, String scriptName) {
        if (!(result instanceof List<?> values) || values.size() < 3) {
            throw new IllegalStateException("Unexpected response from " + scriptName + " Redis script");
        }
        return Decision.builder()
                .allowed(((Number) values.get(0)).longValue() == 1L)
                .remaining(((Number) values.get(1)).longValue())
                .cooldownPeriod(((Number) values.get(2)).longValue())
                .build();
    }

    /** Throws for a denied decision, keeping the legacy contract of resolveRequest. */
    static Decision requireAllowed(Decision decision, String bucketKey) {
        if (!decision.isAllowed()) {
            throw new RateLimitExceededException("Rate limit exceeded for key " + bucketKey, decision);
        }
        return decision;
    }
}
