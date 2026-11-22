package com.project.limiter.utils;

import com.project.limiter.dto.response.ApiKeyResponse;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.dto.response.ProjectResponse;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Customer;
import com.project.limiter.model.Policy;
import com.project.limiter.model.Project;

import java.time.Instant;

public final class EntityMapper {

    public static CustomerResponse toCustomerResponse(Customer customer) {
        if (customer == null) {
            return null;
        }
        return CustomerResponse.builder()
                .id(customer.getId())
                .name(customer.getName())
                .email(customer.getEmail())
                .status(customer.getStatus())
                .createdAt(customer.getCreatedAt())
                .updatedAt(customer.getUpdatedAt())
                .build();
    }

    public static PolicyResponse toPolicyResponse(Policy policy) {
        if (policy == null) {
            return null;
        }
        return PolicyResponse.builder()
                .id(policy.getId())
                .projectId(policy.getProject() != null ? policy.getProject().getId() : null)
                .name(policy.getName())
                .endpoint(policy.getEndpoint())
                .algorithmType(policy.getAlgorithmType())
                .algorithmConfig(policy.getAlgorithmConfig())
                .keyStrategy(policy.getKeyStrategy())
                .failMode(policy.getFailMode())
                .status(policy.getStatus())
                .createdAt(policy.getCreatedAt())
                .updatedAt(policy.getUpdatedAt())
                .protection(policy.getProtection())
                .createdBy(policy.getCreatedBy())
                .createdVia(policy.getCreatedVia())
                .build();
    }

    public static ApiKeyResponse toApiKeyResponse(ApiKey apiKey) {
        if (apiKey == null) {
            return null;
        }
        boolean isExpired = apiKey.getExpiresAt() != null && apiKey.getExpiresAt().isBefore(Instant.now());
        return ApiKeyResponse.builder()
                .id(apiKey.getId())
                .name(apiKey.getName())
                .prefix(apiKey.getPrefix())
                .usage(apiKey.getUsage())
                .status(apiKey.getStatus())
                .expiresAt(apiKey.getExpiresAt())
                .isExpired(isExpired)
                .allowedIps(apiKey.getAllowedIps())
                .scopes(apiKey.getScopeSet())
                .createdAt(apiKey.getCreatedAt())
                .updatedAt(apiKey.getUpdatedAt())
                .build();
    }

    public static ProjectResponse toProjectResponse(Project project) {
        if (project == null) {
            return null;
        }
        return ProjectResponse.builder()
                .id(project.getId())
                .customerId(project.getCustomer() != null ? project.getCustomer().getId() : null)
                .name(project.getName())
                .status(project.getStatus())
                .policyCount(project.getPolicies() != null ? project.getPolicies().size() : 0)
                .createdBy(project.getCreatedBy())
                .createdVia(project.getCreatedVia())
                .createdAt(project.getCreatedAt())
                .updatedAt(project.getUpdatedAt())
                .build();
    }
}
