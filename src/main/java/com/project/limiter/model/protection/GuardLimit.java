package com.project.limiter.model.protection;

import jakarta.validation.constraints.Positive;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Fixed-window allowance of the sensitive-route guard: at most {@code limit} requests per caller per {@code windowMs}.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GuardLimit {

    @Positive(message = "guard limit must be greater than 0")
    private long limit;

    @Positive(message = "guard windowMs must be greater than 0")
    private long windowMs;
}
