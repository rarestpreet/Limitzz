package com.project.limiter.service.impl;

import com.project.limiter.config.RateLimiterLimitsProperties;
import com.project.limiter.dto.response.PlanLimitsResponse;
import com.project.limiter.service.PlanLimitsService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class PlanLimitsServiceImpl implements PlanLimitsService {

    private final RateLimiterLimitsProperties limitsProperties;

    @Override
    public PlanLimitsResponse getPlanLimits() {
        RateLimiterLimitsProperties.ApiKeyLimits apiKey = limitsProperties.getApiKey();
        return PlanLimitsResponse.builder()
                .maxActiveKeys(apiKey.getMaxActivePerCustomer())
                .dailyChecksPerKey(apiKey.getDailyQuota())
                .lifetimeChecksPerKey(apiKey.getLifetimeQuota())
                .guestLifetimeChecks(limitsProperties.getGuest().getLifetimeQuota())
                .maxProjects(limitsProperties.getResources().getMaxProjectsPerCustomer())
                .maxPolicies(limitsProperties.getResources().getMaxPoliciesPerCustomer())
                .build();
    }
}
