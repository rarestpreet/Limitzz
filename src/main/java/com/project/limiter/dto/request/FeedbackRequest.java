package com.project.limiter.dto.request;

import com.project.limiter.model.enums.FeedbackOutcome;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Outcome of a request the protected application let through (A4), linked to the /v1/check decision by its
 * decisionId. Send outcome for logins (SUCCESS / FAILURE), statusCode for anything (404s feed enumeration).
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FeedbackRequest {

    @NotBlank(message = "decisionId is required")
    @Pattern(regexp = "[0-9A-HJKMNP-TV-Z]{26}", message = "decisionId must be the 26-character ULID returned by /v1/check")
    private String decisionId;

    private FeedbackOutcome outcome;

    @Min(value = 100, message = "statusCode must be an HTTP status (100-599)")
    @Max(value = 599, message = "statusCode must be an HTTP status (100-599)")
    private Integer statusCode;
}
