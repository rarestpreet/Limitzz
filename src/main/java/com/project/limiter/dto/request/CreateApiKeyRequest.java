package com.project.limiter.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CreateApiKeyRequest {

    @NotBlank(message = "API key name is required")
    @Size(max = 100, message = "API key name must not exceed 100 characters")
    private String name;

    private Instant expiresAt;

    @Size(max = 500, message = "Allowed IPs string must not exceed 500 characters")
    private String allowedIps;

    /** CHECK is always included; add MANAGE to manage projects and policies with this key. Omitted = CHECK only. */
    private java.util.Set<com.project.limiter.model.enums.ApiKeyScope> scopes;
}
