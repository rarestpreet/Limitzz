package com.project.limiter.service;

import com.project.limiter.dto.response.GuestCheckResult;
import com.project.limiter.model.identity.GuestIdentity;

import com.project.limiter.dto.request.RateLimitTestRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.PolicyResponse;

import java.util.List;

public interface RateLimiterTestService {

    /**
     * Demo check for anonymous visitors. The free quota is counted per guest (signed token) and per device
     * (IP range + request fingerprint); the visitor is refused when either budget is used up.
     */
    GuestCheckResult checkFreeRateLimit(RateLimitTestRequest request, String clientIp, GuestIdentity guest);

    List<PolicyResponse> getDemoPolicies();
}
