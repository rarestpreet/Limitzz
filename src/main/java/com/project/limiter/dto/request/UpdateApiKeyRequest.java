package com.project.limiter.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpdateApiKeyRequest {

    @NotBlank(message = "API key name is required")
    @Size(max = 100, message = "API key name must not exceed 100 characters")
    private String name;

    @Size(max = 500, message = "Allowed IPs string must not exceed 500 characters")
    private String allowedIps;

    /** CHECK is always included; add MANAGE to manage projects and policies with this key. Omitted = unchanged. */
    private java.util.Set<com.project.limiter.model.enums.ApiKeyScope> scopes;
}
