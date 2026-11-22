package com.project.limiter.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PlanLimitsResponse {
    private int maxActiveKeys;
    private long dailyChecksPerKey;
    private long lifetimeChecksPerKey;
    private long guestLifetimeChecks;
    /** Projects an account may have (not counting deleted ones). */
    private int maxProjects;
    /** Policies an account may have across all projects. */
    private int maxPolicies;
}
