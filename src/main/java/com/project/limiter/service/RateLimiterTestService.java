package com.project.limiter.service;

import com.project.limiter.dto.request.RateLimitTestRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.PolicyResponse;

import java.util.List;

public interface RateLimiterTestService {

    Decision checkFreeRateLimit(RateLimitTestRequest request, String clientIp, String guestId);

    List<PolicyResponse> getDemoPolicies();
}
