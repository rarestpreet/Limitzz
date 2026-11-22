package com.project.limiter.dto.response;

import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RateLimitCheckResponse {

    private boolean allowed;
    private Long remaining;
    private Long resetAfterMs;
    private Long retryAfterMs;
    /** Primary reason of a denied or degraded decision (unchanged legacy field). */
    private String reason;

    /** Identifier of this decision (ULID), also present in error responses and logs. */
    private String decisionId;

    /** All reason codes for this decision; empty for a normal allow. */
    private List<String> reasons;

    /** The policy and project that decided (lets SDKs cache them, e.g. after POLICY_CREATED). Omitted on errors. */
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    private java.util.UUID policyId;

    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    private java.util.UUID projectId;
}
