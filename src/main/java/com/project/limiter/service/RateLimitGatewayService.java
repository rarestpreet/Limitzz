package com.project.limiter.service;

import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.dto.response.RateLimitGatewayDecision;
import com.project.limiter.model.decision.DecisionTrace;

public interface RateLimitGatewayService {

    /**
     * Decides one /v1/check request. Reason codes are recorded on {@code trace} for both outcomes and
     * thrown errors, so error responses carry them too.
     */
    RateLimitGatewayDecision checkRateLimit(String rawApiKey, RateLimitCheckRequest request, String callerIp, DecisionTrace trace);
}
