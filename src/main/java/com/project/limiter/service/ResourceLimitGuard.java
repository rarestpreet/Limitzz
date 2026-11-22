package com.project.limiter.service;

import com.project.limiter.config.RateLimiterLimitsProperties;
import com.project.limiter.exception.LimitReachedException;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.UUID;

/** Enforces the per-account caps on projects and policies for every creation path. */
@Component
@RequiredArgsConstructor
public class ResourceLimitGuard {

    private final ProjectRepository projectRepository;
    private final PolicyRepository policyRepository;
    private final RateLimiterLimitsProperties limitsProperties;

    public void requireProjectCapacity(UUID customerId) {
        int max = limitsProperties.getResources().getMaxProjectsPerCustomer();
        if (projectRepository.countByCustomerIdAndStatusNot(customerId, ProjectStatus.TERMINATED) >= max) {
            throw new LimitReachedException("This account has reached its limit of " + max
                    + " projects. Delete a project or contact support to raise the limit.");
        }
    }

    public void requirePolicyCapacity(UUID customerId) {
        int max = limitsProperties.getResources().getMaxPoliciesPerCustomer();
        if (policyRepository.countByProjectCustomerIdAndStatusNot(customerId, PolicyStatus.TERMINATED) >= max) {
            throw new LimitReachedException("This account has reached its limit of " + max
                    + " policies. Delete unused policies or contact support to raise the limit.");
        }
    }
}
