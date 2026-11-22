package com.project.limiter.dto.response;

import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.protection.PolicyProtection;

import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.strategy.KeyStrategyConfig;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PolicyResponse {

    private UUID id;
    private UUID projectId;
    private String name;
    private String endpoint;
    private AlgorithmType algorithmType;
    private AlgorithmConfig algorithmConfig;
    private KeyStrategyConfig keyStrategy;
    private FailMode failMode;
    private PolicyStatus status;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** Stored protection settings (null = defaults). */
    private PolicyProtection protection;

    /** Effective sensitive-route category (explicit setting or detected from the endpoint); null when not sensitive. */
    @Setter
    private SensitiveRouteCategory sensitiveCategory;
    /** User email or key:<prefix>; null for rows created before creation tracking. */
    private String createdBy;
    /** CONSOLE, API or AUTO (created by /v1/check with createIfNotExist). */
    private com.project.limiter.model.enums.CreatedVia createdVia;
}
