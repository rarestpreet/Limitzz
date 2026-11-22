package com.project.limiter.dto.request;

import com.project.limiter.model.enums.OverrideDimension;
import com.project.limiter.model.enums.OverrideType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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
public class CreateOverrideRequest {

    @NotNull(message = "Override type is required (ALLOW or DENY)")
    private OverrideType type;

    @NotNull(message = "Dimension is required (IP, USER_ID or API_KEY)")
    private OverrideDimension dimension;

    @NotBlank(message = "Value is required")
    @Size(max = 255, message = "Value must not exceed 255 characters")
    private String value;

    @Size(max = 500, message = "Reason must not exceed 500 characters")
    private String reason;

    /** Optional ISO-8601 instant in the future; omitted = until revoked. */
    private Instant expiresAt;
}
