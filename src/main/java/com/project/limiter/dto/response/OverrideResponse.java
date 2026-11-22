package com.project.limiter.dto.response;

import com.project.limiter.model.enums.OverrideDimension;
import com.project.limiter.model.enums.OverrideType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OverrideResponse {
    private UUID id;
    private OverrideType type;
    private OverrideDimension dimension;
    private String value;
    private String reason;
    private Instant expiresAt;
    /** True while not revoked and not expired. */
    private boolean active;
    private String createdBy;
    private LocalDateTime createdAt;
    private Instant revokedAt;
    private String revokedBy;
}
