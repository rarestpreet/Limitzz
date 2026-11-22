package com.project.limiter.dto.response;

import com.project.limiter.model.enums.ProjectStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ProjectResponse {

    private UUID id;
    private UUID customerId;
    private String name;
    private ProjectStatus status;
    private int policyCount;
    /** User email or key:<prefix>; null for rows created before creation tracking. */
    private String createdBy;
    /** CONSOLE, API or AUTO (created by /v1/check with createIfNotExist). */
    private com.project.limiter.model.enums.CreatedVia createdVia;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
