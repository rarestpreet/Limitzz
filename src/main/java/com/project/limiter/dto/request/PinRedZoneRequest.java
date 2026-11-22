package com.project.limiter.dto.request;

import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.RedZoneLevel;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/** Operator pin of a red zone: fixes the level (WATCH, ELEVATED or CRITICAL) until expiresAt (or until cleared). */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PinRedZoneRequest {

    @NotNull(message = "dimension is required (IP, USER_ID or DEVICE)")
    private RedZoneDimension dimension;

    @NotBlank(message = "value is required")
    @Size(max = 255, message = "value must be at most 255 characters")
    private String value;

    @NotNull(message = "level is required (WATCH, ELEVATED or CRITICAL)")
    private RedZoneLevel level;

    @Size(max = 500, message = "reason must be at most 500 characters")
    private String reason;

    @Future(message = "expiresAt must be in the future")
    private Instant expiresAt;
}
