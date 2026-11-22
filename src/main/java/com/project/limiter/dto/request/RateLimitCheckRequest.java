package com.project.limiter.dto.request;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RateLimitCheckRequest {

    /**
     * Optional projectId to disambiguate if multiple projects have the same endpoint path.
     */
    private UUID projectId;

    @NotBlank(message = "Endpoint path is required")
    private String endpoint;

    private String clientIp;
    private String userId;
    private Map<String, String> customHeaders;

    /**
     * Optional client device fingerprint from the browser collector ("ds1." + 64 hex). Used only when the
     * account opted in (protection setting deviceSignals); otherwise ignored.
     */
    @Pattern(regexp = "ds1\\.[0-9a-f]{64}", message = "deviceFingerprint must look like ds1.<64 hex characters>")
    private String deviceFingerprint;

    /**
     * Optional concrete request path (e.g. /api/v1/orders/1003) when endpoint is a template or prefix. Used only
     * for enumeration signals (sequential IDs, distinct paths); never part of the rate-limit key.
     */
    @Size(max = 2048, message = "path must be at most 2048 characters")
    private String path;

    /**
     * Optional project by name when projectId is not sent: the endpoint is looked up in that project only. With
     * createIfNotExist, a missing project is created.
     */
    @Size(max = 150, message = "projectName must be at most 150 characters")
    private String projectName;

    /**
     * Create the policy when no policy exists for the endpoint (needs a MANAGE-scoped key and the account setting
     * autoCreatePolicies). Absent or false: unchanged behaviour (404 POLICY_NOT_FOUND).
     */
    private Boolean createIfNotExist;

    /** Template for a policy created by createIfNotExist; ignored when the policy exists. */
    @jakarta.validation.Valid
    private com.project.limiter.model.protection.PolicyTemplate policy;
}
